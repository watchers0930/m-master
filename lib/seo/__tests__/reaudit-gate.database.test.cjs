/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, __dirname, process */
// 6-5 '끔' 관문(codex HIGH 반복 → 설계 재정비): 유료 제출의 유일한 관문 claimTasks(소유자 잠금 안)에서, 정기 재진단을 끈 소유자의
// '아직 보내지 않은' 예약 진단 작업은 점유하지 않고 닫는다. 사용자 진단·이미 보낸 작업은 영향 없음. 실DB(PGlite).
require("../../visibility/__tests__/register.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createRequire } = require("node:module");
const packageDir = process.env.PGLITE_SOCKET_PACKAGE;

test("정기 재진단 '끔' 관문 — claimTasks 가 소유자 잠금 안에서 막는다", { skip: !packageDir && "Set PGLITE_SOCKET_PACKAGE" }, async (t) => {
  const runtime = createRequire(path.join(packageDir, "package.json"));
  const { PGlite } = runtime("@electric-sql/pglite"), { PGLiteSocketServer } = runtime("@electric-sql/pglite-socket");
  const { PrismaClient } = require("@prisma/client");
  const db = await PGlite.create(); let server, client;
  try {
    const root = path.resolve(__dirname, "../../..");
    const ddl = execFileSync(path.join(root, "node_modules/.bin/prisma"), ["migrate", "diff", "--from-empty", "--to-schema-datamodel", path.join(root, "prisma/schema.prisma"), "--script"], { encoding: "utf8" })
      .replace(/CREATE EXTENSION[^;]*;/g, "").replace(/vector\(1536\)/g, "TEXT");
    await db.exec(ddl);
    server = new PGLiteSocketServer({ db, port: 0, host: "127.0.0.1" }); await server.start();
    const conn = server.getServerConn(), address = conn.startsWith("postgres") ? conn : `postgresql://postgres:postgres@${conn}/postgres`;
    client = new PrismaClient({ datasources: { db: { url: address + "?connection_limit=1&sslmode=disable" } } });
    require.cache[require.resolve("../../prisma.ts")] = { exports: { prisma: client } };
    require.cache[require.resolve("../../auth.ts")] = { exports: { requireSession: async () => ({ user: { id: "owner" } }) } };
    const { claimTasks } = require("../tasks.ts");
    const { setReauditDays } = require("../reaudit.ts");

    await client.user.create({ data: { id: "owner", email: "o@example.test", passwordHash: "x", plan: "pro" } });
    await client.setting.create({ data: { ownerId: "owner", budgetMonthly: 100000, seoReauditDays: 7 } });
    const domain = await client.domain.create({ data: { ownerId: "owner", url: "gate.example", market: "ko-KR" } });
    const mk = async (runKey, frozenConfig, taskStatus = "pending", vendorTaskId = null) => {
      const audit = await client.seoAudit.create({ data: { domainId: domain.id, market: "ko-KR", scope: "full", runKey, configHash: runKey, frozenConfig } });
      const task = await client.seoTask.create({ data: { auditId: audit.id, ownerId: "owner", operation: "naver_volume", itemKey: "-", runKey, status: taskStatus, vendorTaskId,
        frozenInput: { host: "gate.example", market: "ko-KR", engine: "naver", keywords: ["근저당확인"] }, reservedKrw: 0 } });
      return task.id;
    };
    const sched = { trigger: "schedule", host: "gate.example" };
    // 소유자당 동시 처리 상한(2건)에 앞 사례가 걸리지 않게, 사례마다 점유된 작업을 끝난 상태로 정리한다
    const settle = () => client.seoTask.updateMany({ where: { status: "claimed" }, data: { status: "completed", leaseUntil: null } });
    const status = async (id) => (await client.seoTask.findUnique({ where: { id }, select: { status: true, failReason: true } }));

    await t.test("켜져 있으면 예약 진단 작업을 점유한다", async () => {
      const id = await mk("on-1", sched);
      const claims = await claimTasks("owner", [id]);
      assert.equal(claims.length, 1, JSON.stringify(await status(id)));
    });
    await t.test("끄면(같은 소유자 잠금) 예약 진단의 보내지 않은 작업은 점유하지 않고 닫는다", async () => {
      await settle();
      const id = await mk("off-1", sched);
      await setReauditDays("owner", null);
      const claims = await claimTasks("owner", [id]);
      assert.equal(claims.length, 0);
      const s = await status(id);
      assert.equal(s.status, "skipped");
      assert.match(s.failReason, /정기 재진단을 꺼서/);
    });
    await t.test("'끔' 전에 점유한 작업도 끈 뒤에는 제출 시작(beginExecution)에서 막힌다(codex HIGH)", async () => {
      await settle();
      await setReauditDays("owner", 7);
      const id = await mk("race-1", sched);
      const [claim] = await claimTasks("owner", [id]);
      assert.ok(claim, "켜진 상태에서 점유");
      await setReauditDays("owner", null);
      const { beginExecution } = require("../tasks.ts");
      await assert.rejects(beginExecution(claim), (e) => e.status === 409);
      assert.equal((await status(id)).status, "claimed", "제출 상태로 넘어가지 않음");
    });
    await t.test("꺼져 있어도 사용자 진단 작업은 영향 없다", async () => {
      await settle();
      const id = await mk("user-1", { host: "gate.example" });
      assert.equal((await claimTasks("owner", [id])).length, 1);
    });
    await t.test("꺼져 있어도 이미 보낸(벤더 작업 번호 있는) 예약 작업은 결과 수거를 위해 점유한다", async () => {
      await settle();
      const id = await mk("sent-1", sched, "submitted", "vendor-1");
      assert.equal((await claimTasks("owner", [id])).length, 1, JSON.stringify(await status(id)));
    });
  } finally {
    if (client) await client.$disconnect(); if (server) await server.stop(); await db.close();
  }
});
