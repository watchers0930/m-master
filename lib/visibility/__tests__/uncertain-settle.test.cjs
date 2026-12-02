/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, __dirname, process */
require("./register.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createRequire } = require("node:module");
const packageDir = process.env.PGLITE_SOCKET_PACKAGE;
// 과금 여부를 모르는 예약금이 매달 예산을 영구 점유하던 결함(운영 11-27 4,202원)의 실 PostgreSQL 회귀 테스트.
test("isolated PostgreSQL: uncertain reservations are booked once and stop occupying the budget", { skip: !packageDir && "Set PGLITE_SOCKET_PACKAGE for isolated PostgreSQL" }, async t => {
  const runtime = createRequire(path.join(packageDir, "package.json"));
  const { PGlite } = runtime("@electric-sql/pglite");
  const { PGLiteSocketServer } = runtime("@electric-sql/pglite-socket");
  const { PrismaClient } = require("@prisma/client");
  const root = path.resolve(__dirname, "../../..");
  const db = await PGlite.create();
  let client, server;
  try {
    const ddl = execFileSync(path.join(root, "node_modules/.bin/prisma"), ["migrate", "diff", "--from-empty", "--to-schema-datamodel", path.join(root, "prisma/schema.prisma"), "--script"], { encoding: "utf8" })
      .replace(/CREATE EXTENSION[^;]*;/g, "").replace(/vector\(1536\)/g, "TEXT");
    await db.exec(ddl);
    server = new PGLiteSocketServer({ db, port: 0, host: "127.0.0.1" }); await server.start();
    const connection = server.getServerConn();
    const address = connection.startsWith("postgres") ? connection : `postgresql://postgres:postgres@${connection}/postgres`;
    client = new PrismaClient({ datasources: { db: { url: address + (address.includes("?") ? "&" : "?") + "connection_limit=1&sslmode=disable" } } });
    require.cache[require.resolve("../../prisma.ts")] = { exports: { prisma: client } };
    require.cache[require.resolve("../../auth.ts")] = { exports: { requireSession: async () => { throw new Error("Unauthorized"); } } };
    const { settleUncertainReservations } = require("../uncertain-settle.ts");
    const { pendingReservedKrw } = require("../budget.ts");
    const { checkSeoBudget } = require("../../seo/budget.ts");

    const now = new Date();
    const owner = (await client.user.create({ data: { email: "owner@example.test", passwordHash: "x", plan: "pro" } })).id;
    const foreign = (await client.user.create({ data: { email: "foreign@example.test", passwordHash: "x", plan: "pro" } })).id;
    await client.setting.create({ data: { ownerId: owner, budgetMonthly: 100000 } });
    const domain = async ownerId => (await client.domain.create({ data: { ownerId, url: `${ownerId}.example.test` } })).id;
    const ownDomain = await domain(owner), foreignDomain = await domain(foreign);
    const audit = async domainId => (await client.seoAudit.create({ data: { domainId, scope: "full", runKey: domainId, configHash: "h", frozenConfig: {} } })).id;
    const ownAudit = await audit(ownDomain), foreignAudit = await audit(foreignDomain);
    let n = 0;
    const task = (auditId, ownerId, data) => client.seoTask.create({ data: { auditId, ownerId, operation: "op", itemKey: String(n++), runKey: "r", frozenInput: {}, ...data } });
    const unknownCharge = await task(ownAudit, owner, { status: "uncertain", failReason: "submission_uncertain", reservedKrw: 4000 });
    const knownCharge = await task(ownAudit, owner, { status: "uncertain", failReason: "result_reconciliation_required", reservedKrw: 500, costKrw: 100, ledgerRecordedAt: now });
    const inFlight = await task(ownAudit, owner, { status: "submitted", reservedKrw: 300 });
    const foreignTask = await task(foreignAudit, foreign, { status: "uncertain", reservedKrw: 700 });
    const report = (ownerId, domainId, minutesAgo) => client.consultingReport.create({ data: {
      ownerId, domainId, inputSnapshotHash: `h${n++}`, inputSnapshot: {}, promptVersion: "p", model: "gpt-4o", attemptId: `a${n}`,
      status: "uncertain", reservedKrw: 2000, startedAt: new Date(now.getTime() - minutesAgo * 60000) } });
    const staleReport = await report(owner, ownDomain, 25 * 60); // 24시간 지난 것만 확정
    const freshReport = await report(owner, ownDomain, 10); // 생성 임대(5분)는 지났지만 늦은 정산 허용 구간
    const spend = async () => (await client.costLedger.aggregate({ where: { ownerId: owner }, _sum: { krw: true } }))._sum.krw ?? 0;

    await t.test("books unknown charges, releases known remainders, leaves in-flight and fresh work alone", async () => {
      const before = await client.$transaction(tx => pendingReservedKrw(tx, owner));
      assert.equal(before, 4000 + 500 + 300 + 2000 + 2000);
      const settled = await client.$transaction(tx => settleUncertainReservations(tx, owner, now));
      assert.equal(settled, 3);
      assert.equal(await spend(), 4000 + 2000);
      assert.equal(await client.$transaction(tx => pendingReservedKrw(tx, owner)), 300 + 2000);
      const a = await client.seoTask.findUnique({ where: { id: unknownCharge.id } });
      assert.deepEqual([a.status, a.reservedKrw, a.costKrw, a.ledgerRecordedAt?.getTime()], ["uncertain", 0, 4000, now.getTime()]);
      const b = await client.seoTask.findUnique({ where: { id: knownCharge.id } });
      assert.deepEqual([b.reservedKrw, b.costKrw], [0, 100]);
      assert.equal((await client.seoTask.findUnique({ where: { id: inFlight.id } })).reservedKrw, 300);
      assert.equal((await client.seoTask.findUnique({ where: { id: foreignTask.id } })).reservedKrw, 700);
      const s = await client.consultingReport.findUnique({ where: { id: staleReport.id } });
      assert.equal(s.status, "uncertain"); assert.equal(s.reservedKrw, 0); assert.equal(s.costKrw, 2000);
      assert.equal((await client.costLedger.findUnique({ where: { id: s.ledgerId } })).kind, "consulting");
      assert.equal((await client.consultingReport.findUnique({ where: { id: freshReport.id } })).reservedKrw, 2000);
      assert.equal(await client.auditLog.count({ where: { actor: owner, action: { endsWith: "uncertain_settled" } } }), 3);
      assert.equal((await client.seoAudit.findUnique({ where: { id: ownAudit } })).costKrw, 4000); // 마감된 감사 화면 합계도 원장과 일치
    });
    await t.test("second run is a no-op (no double booking)", async () => {
      assert.equal(await client.$transaction(tx => settleUncertainReservations(tx, owner, now)), 0);
      assert.equal(await spend(), 6000);
    });
    await t.test("a rejected budget gate rolls back its own settlement; the cron path commits it independently", async () => {
      const { settleUncertainForAllOwners } = require("../uncertain-sweep.ts");
      await task(ownAudit, owner, { status: "uncertain", reservedKrw: 90000 });
      // 지출 6,000 + 예약(300+2,000+90,000) + 2,000 > 상한 100,000 → 거절, 같은 트랜잭션의 정리도 롤백된다.
      await assert.rejects(client.$transaction(tx => checkSeoBudget(tx, owner, "pro", 2000)), e => e.code === "rate_limited");
      assert.equal(await spend(), 6000);
      assert.deepEqual(await settleUncertainForAllOwners(now), { settled: 2, failed: 0 }); // 본인 90,000 + 다른 소유자 700
      assert.equal(await spend(), 96000);
      assert.equal(await client.$transaction(tx => pendingReservedKrw(tx, owner)), 2300);
      assert.equal((await client.seoTask.findUnique({ where: { id: foreignTask.id } })).reservedKrw, 0);
      await client.$transaction(tx => checkSeoBudget(tx, owner, "pro", 1000));
      await assert.rejects(client.$transaction(tx => checkSeoBudget(tx, owner, "pro", 2000)), e => e.code === "rate_limited");
      assert.deepEqual(await settleUncertainForAllOwners(now), { settled: 0, failed: 0 });
    });
    await t.test("a large backlog is settled in committed batches across one sweep", async () => {
      const { settleUncertainForAllOwners } = require("../uncertain-sweep.ts");
      const big = (await client.user.create({ data: { email: "big@example.test", passwordHash: "x", plan: "pro" } })).id;
      const bigAudit = await audit(await domain(big));
      for (let i = 0; i < 120; i++) await task(bigAudit, big, { status: "uncertain", reservedKrw: 10 });
      assert.deepEqual(await settleUncertainForAllOwners(now), { settled: 120, failed: 0 });
      assert.equal(await client.seoTask.count({ where: { ownerId: big, reservedKrw: { gt: 0 } } }), 0);
      assert.equal((await client.costLedger.aggregate({ where: { ownerId: big }, _sum: { krw: true } }))._sum.krw, 1200);
    });
    await t.test("one call never settles more than the batch (SEO and consulting combined)", async () => {
      const { SETTLE_BATCH } = require("../uncertain-settle.ts");
      const cap = (await client.user.create({ data: { email: "cap@example.test", passwordHash: "x", plan: "pro" } })).id;
      const capDomain = await domain(cap), capAudit = await audit(capDomain);
      for (let i = 0; i < SETTLE_BATCH - 5; i++) await task(capAudit, cap, { status: "uncertain", reservedKrw: 10 });
      for (let i = 0; i < 10; i++) await report(cap, capDomain, 25 * 60);
      assert.equal(await client.$transaction(tx => settleUncertainReservations(tx, cap, now)), SETTLE_BATCH);
      assert.equal(await client.consultingReport.count({ where: { ownerId: cap, reservedKrw: { gt: 0 } } }), 5);
      assert.equal(await client.$transaction(tx => settleUncertainReservations(tx, cap, now)), 5);
    });
    await t.test("a failing discovery query is isolated and reported, not thrown", async () => {
      const { settleUncertainForAllOwners } = require("../uncertain-sweep.ts");
      const original = client.seoTask.findMany;
      client.seoTask.findMany = async () => { throw new Error("db down"); };
      try { assert.deepEqual(await settleUncertainForAllOwners(now), { settled: 0, failed: 1 }); }
      finally { client.seoTask.findMany = original; }
    });
    await t.test("next month the booked amount no longer counts and nothing stays reserved", async () => {
      const { monthStartKst } = require("../budget.ts");
      const next = new Date(monthStartKst(now).getTime() + 40 * 86400000);
      const nextMonthSpend = (await client.costLedger.aggregate({ where: { ownerId: owner, occurredAt: { gte: monthStartKst(next) } }, _sum: { krw: true } }))._sum.krw ?? 0;
      assert.equal(nextMonthSpend, 0);
      assert.equal(await client.$transaction(tx => pendingReservedKrw(tx, owner)), 2300); // 진행 중 300 + 임대 안 끝난 컨설팅 2,000만
    });
  } finally {
    await client?.$disconnect();
    await server?.stop();
    await db.close();
  }
});
