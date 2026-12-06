/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, __dirname, process */
// 6-8: 플랜 키워드 한도가 차면 새 진단 키워드가 저장되지 않았다. 다시 얻을 수 있는 발견 관측치만 지워 자리를 만든다.
require("../../visibility/__tests__/register.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createRequire } = require("node:module");
const packageDir = process.env.PGLITE_SOCKET_PACKAGE;

test("reclaimKeywordRoom: 이력·유료 지표·진행 중 작업·이번 진단 키워드는 지키고 낮은 검색량부터 지운다", { skip: !packageDir && "Set PGLITE_SOCKET_PACKAGE" }, async (t) => {
  const runtime = createRequire(path.join(packageDir, "package.json"));
  const { PGlite } = runtime("@electric-sql/pglite"), { PGLiteSocketServer } = runtime("@electric-sql/pglite-socket");
  const { PrismaClient } = require("@prisma/client");
  const db = await PGlite.create(); let server, client;
  try {
    const root = path.resolve(__dirname, "../../..");
    const ddl = execFileSync(path.join(root, "node_modules/.bin/prisma"), ["migrate", "diff", "--from-empty", "--to-schema-datamodel", path.join(root, "prisma/schema.prisma"), "--script"], { encoding: "utf8" })
      .replace(/CREATE EXTENSION[^;]*;/g, "").replace(/vector\(1536\)/g, "TEXT");
    await db.exec(ddl);
    await db.exec(`INSERT INTO users(id,email,password_hash,updated_at,plan) VALUES ('owner','o@example.test','x',now(),'pro');
      INSERT INTO domains(id,owner_id,url) VALUES ('d','owner','a.example'),('other','owner','b.example');
      INSERT INTO seo_audits(id,domain_id,scope,run_key,config_hash,frozen_config) VALUES ('old','d','full','r1','h','{}'),('cur','d','full','r2','h','{}');`);
    const kw = (id, extra = {}) => {
      const cols = { id, domain_id: "d", keyword: id, normalized_keyword: id, market: "ko-KR", engine: "google", last_audit_id: "old", updated_at: "2026-11-01", ...extra };
      const keys = Object.keys(cols);
      return db.query(`INSERT INTO seo_keywords(${keys.join(",")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")})`, keys.map((k) => cols[k]));
    };
    // 지워도 되는 발견 관측치(검색량 낮은 순: v0 → v10 → v99)
    await kw("v99", { search_volume: 99 }); await kw("v10", { search_volume: 10 }); await kw("v0", { search_volume: 0 });
    // 지키는 행들
    await kw("ranked"); await db.exec(`INSERT INTO seo_rankings(id,domain_id,keyword_id,audit_id,source,engine,status,device,captured_at) VALUES ('r','d','ranked','old','serp','google','ranked','desktop',now())`);
    await kw("demand"); await db.exec(`INSERT INTO seo_demand_points(id,domain_id,keyword_id,market,location,year,month,volume,audit_id) VALUES ('p','d','demand','ko-KR',2410,2026,11,5,'old')`);
    await kw("paid", { difficulty: 30 });
    await kw("resv", { reservation_only: true });
    await kw("inflight"); await db.exec(`INSERT INTO seo_tasks(id,audit_id,owner_id,operation,item_key,run_key,frozen_input,updated_at) VALUES ('t','cur','owner','serp_google','k','rk','{"reservedKeywordId":"inflight"}',now())`);
    await kw("metric-inflight"); await db.exec(`INSERT INTO seo_tasks(id,audit_id,owner_id,operation,item_key,run_key,frozen_input,updated_at) VALUES ('t2','old','owner','kw_difficulty','k2','rk2','{"keywordIds":["x","metric-inflight"],"keywords":["a","b"]}',now())`);
    await kw("uncertain-ref"); await db.exec(`INSERT INTO seo_tasks(id,audit_id,owner_id,operation,item_key,run_key,status,frozen_input,updated_at) VALUES ('t3','old','owner','kw_demand','k3','rk3','uncertain','{"keywordIds":["uncertain-ref"]}',now())`);
    await kw("thisaudit", { last_audit_id: "cur" });
    await kw("kept-id");
    await kw("other-domain", { domain_id: "other" });

    server = new PGLiteSocketServer({ db, port: 0, host: "127.0.0.1" }); await server.start();
    const conn = server.getServerConn(), address = conn.startsWith("postgres") ? conn : `postgresql://postgres:postgres@${conn}/postgres`;
    client = new PrismaClient({ datasources: { db: { url: address + "?connection_limit=1&sslmode=disable" } } });
    const { reclaimKeywordRoom } = require("../keyword-reclaim.ts");
    const ids = async () => (await client.seoKeyword.findMany({ select: { id: true }, orderBy: { id: "asc" } })).map((k) => k.id);
    const run = (need) => client.$transaction((tx) => reclaimKeywordRoom(tx, { domainId: "d", need, keepAuditId: "cur", keepIds: ["kept-id"] }));

    await t.test("필요한 수만큼, 검색량 낮은 것부터 지운다", async () => {
      assert.equal(await run(2), 2);
      const left = await ids();
      assert.ok(!left.includes("v0") && !left.includes("v10") && left.includes("v99"));
    });
    await t.test("지킬 행만 남으면 더 지우지 않는다", async () => {
      assert.equal(await run(50), 1); // v99 하나만 남아 있었다
      assert.deepEqual(await ids(), ["demand", "inflight", "kept-id", "metric-inflight", "other-domain", "paid", "ranked", "resv", "thisaudit", "uncertain-ref"]);
    });
    await t.test("need 0 이면 아무것도 안 한다", async () => {
      assert.equal(await run(0), 0);
    });
    await t.test("다른 도메인 작업·자유 문자열 속 ID 는 보호 근거가 아니다(codex LOW)", async () => {
      await kw("loose1", { search_volume: 1 }); await kw("loose2", { search_volume: 2 });
      await db.exec(`INSERT INTO seo_audits(id,domain_id,scope,run_key,config_hash,frozen_config) VALUES ('oa','other','full','o1','h','{}');
        INSERT INTO seo_tasks(id,audit_id,owner_id,operation,item_key,run_key,frozen_input,updated_at) VALUES
          ('t4','oa','owner','serp_google','k4','rk4','{"reservedKeywordId":"loose1"}',now()),
          ('t5','cur','owner','serp_google','k5','rk5','{"keyword":"debug-loose2-tail"}',now());`);
      assert.equal(await run(5), 2);
      const left = await ids();
      assert.ok(!left.includes("loose1") && !left.includes("loose2"), String(left));
    });
    await t.test("writeKeywords: 한도를 이미 넘었어도 초과분까지 정리하고, 관측이 지표를 덮어도 검색량 높은 후보부터 넣는다(codex MED)", async () => {
      const { PLAN_LIMITS } = require("../../billing/limits.ts");
      const { writeKeywords } = require("../keywords.ts");
      await db.exec(`INSERT INTO domains(id,owner_id,url) VALUES ('w','owner','w.example');
        INSERT INTO seo_audits(id,domain_id,scope,run_key,config_hash,frozen_config) VALUES ('wa','w','full','w1','h','{}');`);
      for (const id of ["w1", "w2", "w3"]) await kw(id, { domain_id: "w", search_volume: 5 });
      const limit = PLAN_LIMITS.pro.seoKeywordsPerDomain;
      PLAN_LIMITS.pro.seoKeywordsPerDomain = 2; // 3개 있음 → 이미 1개 초과
      const metric = (keyword, searchVolume) => ({ keyword, engine: "google", searchVolume, volumeScale: null, volumePeriod: null, competition: null, competitionRaw: null });
      try {
        await client.$transaction((tx) => writeKeywords(tx, "w", "ko-KR",
          [metric("큰검색량", 1000), metric("작은검색량", 1)], [{ keyword: "큰검색량", engine: "google" }], "pro", "wa", null));
      } finally { PLAN_LIMITS.pro.seoKeywordsPerDomain = limit; }
      const left = (await client.seoKeyword.findMany({ where: { domainId: "w" }, select: { keyword: true } })).map((k) => k.keyword).sort();
      assert.ok(left.length <= 2, `한도 2 이하여야 함: ${left}`);
      assert.ok(left.includes("큰검색량"), `검색량 큰 후보가 저장돼야 함: ${left}`);
    });
    await t.test("순위·수요 이력이 지워지지 않았다", async () => {
      assert.equal((await db.query("SELECT count(*)::int n FROM seo_rankings")).rows[0].n, 1);
      assert.equal((await db.query("SELECT count(*)::int n FROM seo_demand_points")).rows[0].n, 1);
    });
  } finally {
    if (client) await client.$disconnect(); if (server) await server.stop(); await db.close();
  }
});
