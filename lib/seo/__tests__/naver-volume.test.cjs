/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, __dirname, process, global */
require("../../visibility/__tests__/register.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createRequire } = require("node:module");
const packageDir = process.env.PGLITE_SOCKET_PACKAGE;
const row = (relKeyword, pc, mobile, compIdx = "중간") => ({ relKeyword, monthlyPcQcCnt: pc, monthlyMobileQcCnt: mobile, monthlyAvePcCtr: 0.5, monthlyAveMobileCtr: 1.2, plAvgDepth: 15, compIdx });

// DB 없이 항상 도는 변환 검증(요청하지 않은 연관 키워드 배제·표기 통일·10 미만 처리).
test("네이버 검색량 변환: 요청 키워드만, 띄어쓰기 없는 표기로, 10 미만은 숫자로 만들지 않는다", () => {
  const { naverVolumeTargets, naverCheckpoint, NAVER_VOLUME_CAP } = require("../adapters/naver-volume.ts");
  assert.deepEqual(naverVolumeTargets([" 근저당  확인 ", "AI"], ["근저당확인", "ai", "전세(사기)", "가".repeat(41), "전세 사기"]), ["근저당 확인", "AI", "전세 사기"]);
  assert.equal(naverVolumeTargets([], Array.from({ length: 60 }, (_, i) => `키워드${String.fromCharCode(0xac00 + i)}`)).length, NAVER_VOLUME_CAP);
  const stat = (keyword, pcQc, mobileQc, lt10 = false) => ({ keyword, pcQc, mobileQc, lt10, compIdx: "중간", pcCtr: null, mobileCtr: null, plAvgDepth: null });
  const stats = new Map([["근저당확인", stat("근저당 확인", 10, 20)], ["ai", stat("AI", null, null, true)], ["전세", stat("전세", 5, 5)]]);
  const cp = naverCheckpoint(["근저당 확인", "AI", "전세 사기"], stats);
  assert.deepEqual(cp.metrics.map(m => [m.keyword, m.engine, m.searchVolume, m.volumeScale]), [["근저당확인", "naver", 30, null], ["AI", "naver", null, "10 미만"]]);
});

test("isolated PostgreSQL: 네이버 검색량 — 발견 뒤 예약, 무료 실행, engine=naver 저장, 기존 소비처는 구글만", { skip: !packageDir && "Set PGLITE_SOCKET_PACKAGE for isolated PostgreSQL" }, async t => {
  const runtime = createRequire(path.join(packageDir, "package.json"));
  const { PGlite } = runtime("@electric-sql/pglite");
  const { PGLiteSocketServer } = runtime("@electric-sql/pglite-socket");
  const { PrismaClient } = require("@prisma/client");
  const root = path.resolve(__dirname, "../../..");
  const db = await PGlite.create();
  let client, server;
  const pricing = process.env.SEO_VERIFIED_PRICING_JSON;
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
    // 가짜 네이버: 힌트를 기록하고, 요청과 무관한 연관 키워드까지 섞어 돌려준다(실제 도구처럼).
    const calls = []; let rows = [], fail = null;
    const fakeClient = { get: async (apiPath, query) => { calls.push({ apiPath, hints: String(query.hintKeywords).split(",") }); if (fail) throw fail; return { keywordList: rows }; } };
    const corePath = require.resolve("../../ads/account-core.ts");
    const realCore = require(corePath);
    require.cache[corePath].exports = { ...realCore, withAccountClient: async (account, deps, work) => { assert.equal(account.status, "active"); assert.equal(typeof deps.callBudget, "function"); return work(fakeClient); } };
    const { NaverAdsError } = require("../../external/naver-searchad.ts");
    const { scheduleMetricTasks } = require("../metric-scheduling.ts");
    const { claimTask } = require("../tasks.ts");
    const { executeTask } = require("../execute.ts");
    const { NAVER_NO_ACCOUNT, NAVER_LOOKUP_FAILED } = require("../naver-volume.ts");
    const { NAVER_VOLUME_CAP, NAVER_VOLUME_PERIOD } = require("../adapters/naver-volume.ts");
    const { collectSeeds } = require("../../ads/keywords.ts");
    delete process.env.SEO_VERIFIED_PRICING_JSON; // 유료 지표는 단가 미검증으로 보류 — 네이버(무료)는 영향 없어야 한다

    const owner = (await client.user.create({ data: { email: "owner@example.test", passwordHash: "x", plan: "pro" } })).id;
    await client.setting.create({ data: { ownerId: owner, budgetMonthly: 100000 } });
    const domain = (await client.domain.create({ data: { ownerId: owner, url: "vestra.example", market: "ko-KR" } })).id;
    let n = 0;
    const metric = (keyword, searchVolume) => ({ keyword, engine: "google", searchVolume, volumeScale: null, volumePeriod: null, competition: null, competitionRaw: null });
    // 진단 1건 + 키워드 발견 완료 상태를 만든다. found = [키워드, 구글 검색량]
    const audit = async (seeds, found, market = "ko-KR") => {
      const runKey = `run-${n++}`;
      const config = { domainId: domain, runKey, host: "vestra.example", market, scope: "research", engines: ["google"], requestedPages: null, autoRankings: false, metricScheduling: "waiting", ...(seeds.length ? { keywords: seeds } : {}) };
      const a = await client.seoAudit.create({ data: { domainId: domain, market, scope: "research", runKey, configHash: runKey, frozenConfig: config } });
      await client.seoTask.create({ data: { auditId: a.id, ownerId: owner, operation: "keywords_for_site", itemKey: "-", runKey, status: "completed", frozenInput: { host: "vestra.example", market },
        resultCheckpoint: { metrics: found.map(([k, v]) => metric(k, v)), observations: [], crawledPages: null } } });
      for (const [keyword, searchVolume] of found)
        await client.seoKeyword.upsert({ where: { domainId_market_engine_normalizedKeyword: { domainId: domain, market, engine: "google", normalizedKeyword: keyword } },
          create: { domainId: domain, market, engine: "google", keyword, normalizedKeyword: keyword, searchVolume, lastAuditId: a.id }, update: { lastAuditId: a.id, searchVolume } });
      await scheduleMetricTasks(owner, a.id);
      return { id: a.id, naver: await client.seoTask.findFirst({ where: { auditId: a.id, operation: "naver_volume" } }) };
    };
    const run = async task => { const claim = await claimTask(owner, task.id); assert.ok(claim, "naver task must be claimable without a verified price"); await executeTask(claim, { post: async () => { throw new Error("must not call DataForSEO"); } }); return client.seoTask.findUnique({ where: { id: task.id } }); };
    const naverRows = () => client.seoKeyword.findMany({ where: { domainId: domain, engine: "naver" }, orderBy: { keyword: "asc" } });

    let first;
    await t.test("예약: 씨앗 먼저 + 발견 키워드, 띄어쓰기 변형은 하나, 무료(예약금 0), 유료 지표가 보류돼도 대기 상태", async () => {
      const a = first = await audit(["근저당 확인"], [["근저당 확인", 320], ["근저당확인", 320], ["전세계약 주의사항", 170], ["깡통전세 확인", 90], ["c++ 계약", 50]]);
      assert.deepEqual([a.naver.status, a.naver.reservedKrw, a.naver.itemKey], ["pending", 0, "discovered"]);
      assert.deepEqual(a.naver.frozenInput.keywords, ["근저당 확인", "전세계약 주의사항", "깡통전세 확인"]); // 특수문자 문구는 도구에 보낼 수 없어 제외
      assert.equal(a.naver.frozenInput.engine, "naver");
      const paid = await client.seoTask.findMany({ where: { auditId: a.id, operation: { in: ["kw_difficulty", "kw_demand", "kw_ads"] } } });
      assert.ok(paid.length && paid.every(p => ["failed", "skipped"].includes(p.status) && p.reservedKrw === 0)); // 유료는 전부 보류
    });
    await t.test("광고 계정이 없으면 실패가 아니라 건너뜀, 네이버 호출 없음", async () => {
      const done = await run(first.naver);
      assert.deepEqual([done.status, done.failReason], ["skipped", NAVER_NO_ACCOUNT]);
      assert.equal(calls.length, 0);
      assert.equal((await naverRows()).length, 0);
    });
    await client.adAccount.create({ data: { ownerId: owner, naverCustomerId: "1234567", label: "테스트", apiKeyEnc: "sealed", secretKeyEnc: "sealed", status: "active" } });

    await t.test("실행: PC+모바일 합계를 engine=naver 행에 저장, 10 미만·미반환·연관 키워드 처리, 비용 원장 없음", async () => {
      const a = await audit(["근저당 확인"], [["근저당 확인", 320], ["전세계약 주의사항", 170], ["깡통전세 확인", 90], ["등기부등본 해석", 40]]);
      rows = [row("근저당확인", 900, 2100, "높음"), row("전세계약주의사항", "< 10", "< 10"), row("깡통전세확인", "< 10", 40, "낮음"), row("전세", 50000, 150000)]; // '전세'는 요청하지 않은 연관 키워드, '등기부등본해석'은 미반환
      const ledger = await client.costLedger.count();
      const done = await run(a.naver);
      assert.deepEqual([done.status, done.failReason, done.reservedKrw, done.costKrw], ["completed", null, 0, 0]);
      assert.deepEqual(calls, [{ apiPath: "/keywordstool", hints: ["근저당확인", "전세계약주의사항", "깡통전세확인", "등기부등본해석"] }]);
      const saved = (await naverRows()).map(k => [k.keyword, k.searchVolume, k.volumeScale, k.volumePeriod, k.competitionRaw, k.volumeSource]);
      assert.deepEqual(saved, [
        ["근저당확인", 3000, null, NAVER_VOLUME_PERIOD, "높음", "naver_searchad"], // 네이버 표기(띄어쓰기 없음)로 저장
        ["깡통전세확인", 40, "한쪽 10 미만 제외", NAVER_VOLUME_PERIOD, "낮음", "naver_searchad"],
        ["전세계약주의사항", null, "10 미만", NAVER_VOLUME_PERIOD, "중간", "naver_searchad"],
      ]);
      const google = await client.seoKeyword.findUnique({ where: { domainId_market_engine_normalizedKeyword: { domainId: domain, market: "ko-KR", engine: "google", normalizedKeyword: "근저당 확인" } } });
      assert.deepEqual([google.searchVolume, google.volumeSource], [320, null]); // 구글 행은 그대로
      assert.equal(await client.costLedger.count(), ledger);
      assert.equal((await client.seoAudit.findUnique({ where: { id: a.id } })).costKrw, 0);
    });
    await t.test("표기(띄어쓰기)만 다른 키워드로 다시 진단해도 같은 네이버 행을 갱신한다(행이 늘지 않는다)", async () => {
      calls.length = 0;
      const a = await audit([], [["근저당확인", 320]]);
      rows = [row("근저당확인", 1000, 2500, "높음")];
      assert.equal((await run(a.naver)).status, "completed");
      const saved = await naverRows();
      assert.equal(saved.length, 3);
      assert.equal(saved.find(k => k.keyword === "근저당확인").searchVolume, 3500);
    });
    await t.test("조회 실패는 단순 실패(과금 미확정 상태를 만들지 않는다), 저장된 값은 그대로", async () => {
      const a = await audit([], [["근저당 확인", 320]]);
      fail = new NaverAdsError("ads_unavailable");
      const done = await run(a.naver);
      fail = null;
      assert.deepEqual([done.status, done.failReason, done.reservedKrw], ["failed", NAVER_LOOKUP_FAILED, 0]);
      assert.equal(await client.seoTask.count({ where: { ownerId: owner, status: "uncertain" } }), 0);
      assert.equal((await naverRows()).find(k => k.keyword === "근저당확인").searchVolume, 3500);
    });
    await t.test("실행 도중 끊겨 '진행 중'으로 남은 무료 작업은 과금 미확정이 아니라 다시 대기 → 크론이 무과금으로 마저 실행", async () => {
      const { resumeBatch } = require("../resume-batch.ts");
      const a = await audit([], [["근저당 확인", 320]]);
      // 점유 뒤 프로세스가 죽은 상황: submitted + 임대 만료, 공급사 id·결과 없음
      await client.seoTask.update({ where: { id: a.naver.id }, data: { status: "submitted", leaseUntil: new Date(Date.now() - 1000), claimVersion: { increment: 1 } } });
      rows = [row("근저당확인", 1100, 2600, "높음")]; calls.length = 0;
      const realFetch = global.fetch; let paid = 0;
      global.fetch = async () => { paid++; throw new Error("must not purchase"); };
      try { await resumeBatch({ limit: 100, passes: 5 }); } finally { global.fetch = realFetch; }
      const done = await client.seoTask.findUnique({ where: { id: a.naver.id } });
      assert.equal(done.status, "completed");
      assert.equal(paid, 0);
      assert.equal(calls.length, 1);
      assert.equal(await client.seoTask.count({ where: { ownerId: owner, status: "uncertain" } }), 0);
      assert.equal((await naverRows()).find(k => k.keyword === "근저당확인").searchVolume, 3700);
      assert.notEqual((await client.seoAudit.findUnique({ where: { id: a.id } })).status, "pending"); // 화면을 닫아도 진단이 마감된다
    });
    await t.test("키워드 한도에 걸려 저장하지 못하면 조용한 완료가 아니라 부분 완료로 알린다", async () => {
      const { PLAN_LIMITS } = require("../../billing/limits.ts");
      const a = await audit([], [["한도시험", 10]]);
      rows = [row("한도시험", 100, 200)];
      // 남은 행을 모두 정리 불가(유료 지표 보유)로 만든다 — 6-8 정리로도 자리를 못 만드는 경우
      const snapshot = await client.seoKeyword.findMany({ where: { domainId: domain }, select: { id: true, difficulty: true } });
      await client.seoKeyword.updateMany({ where: { domainId: domain, difficulty: null }, data: { difficulty: 1 } });
      const limit = PLAN_LIMITS.pro.seoKeywordsPerDomain;
      PLAN_LIMITS.pro.seoKeywordsPerDomain = await client.seoKeyword.count({ where: { domainId: domain } });
      let done;
      try { done = await run(a.naver); } finally {
        PLAN_LIMITS.pro.seoKeywordsPerDomain = limit;
        for (const k of snapshot) if (k.difficulty === null) await client.seoKeyword.update({ where: { id: k.id }, data: { difficulty: null } });
      }
      assert.equal(done.status, "partial");
      assert.match(done.failReason, /한도.*1개/);
      assert.equal((await naverRows()).some(k => k.keyword === "한도시험"), false);
    });
    await t.test("6-8: 한도가 차도 다시 얻을 수 있는 발견 관측치를 정리해 새 키워드를 저장한다", async () => {
      const { PLAN_LIMITS } = require("../../billing/limits.ts");
      const a = await audit([], [["정리시험", 10]]);
      rows = [row("정리시험", 100, 200)];
      await client.seoKeyword.create({ data: { domainId: domain, market: "ko-KR", engine: "google", keyword: "버릴관측치", normalizedKeyword: "버릴관측치", searchVolume: 0 } });
      const limit = PLAN_LIMITS.pro.seoKeywordsPerDomain;
      const cap = await client.seoKeyword.count({ where: { domainId: domain } });
      PLAN_LIMITS.pro.seoKeywordsPerDomain = cap;
      let done;
      try { done = await run(a.naver); } finally { PLAN_LIMITS.pro.seoKeywordsPerDomain = limit; }
      assert.equal(done.status, "completed");
      assert.equal((await naverRows()).some(k => k.keyword === "정리시험"), true);
      assert.equal(await client.seoKeyword.count({ where: { domainId: domain } }), cap, "한도를 넘지 않고 한 자리를 정리해 저장");
    });
    await t.test("플랜이 내려가 기능이 막혀도 던지지 않고 건너뜀 — 같은 묶음의 유료 결과 수거 점유를 되돌리지 않는다", async () => {
      const { claimTasks } = require("../tasks.ts");
      const a = await audit([], [["근저당 확인", 320]]);
      const paid = await client.seoTask.create({ data: { auditId: a.id, ownerId: owner, operation: "labs_ranked", itemKey: "paid", runKey: "r", frozenInput: { host: "vestra.example", market: "ko-KR" }, status: "submitted", vendorTaskId: `sent-${a.id}` } });
      await client.user.update({ where: { id: owner }, data: { plan: "free" } });
      let claims;
      try { claims = await claimTasks(owner, [paid.id, a.naver.id]); } finally { await client.user.update({ where: { id: owner }, data: { plan: "pro" } }); }
      assert.deepEqual(claims.map(c => c.id), [paid.id]);
      assert.equal((await client.seoTask.findUnique({ where: { id: a.naver.id } })).status, "skipped");
      assert.equal((await client.seoTask.findUnique({ where: { id: paid.id } })).status, "claimed");
      await client.seoTask.update({ where: { id: paid.id }, data: { status: "completed", leaseUntil: null } });
    });
    await t.test("키가 무효가 된 계정은 '미연결 건너뜀'으로 숨기지 않고 실패로 알린다", async () => {
      const { NAVER_KEY_INVALID } = require("../naver-volume.ts");
      const a = await audit([], [["근저당 확인", 320]]);
      await client.adAccount.updateMany({ where: { ownerId: owner }, data: { status: "invalid_key" } });
      calls.length = 0;
      let done;
      try { done = await run(a.naver); } finally { await client.adAccount.updateMany({ where: { ownerId: owner }, data: { status: "active" } }); }
      assert.deepEqual([done.status, done.failReason], ["failed", NAVER_KEY_INVALID]);
      assert.equal(calls.length, 0);
    });
    await t.test("상한: 한 진단에서 최대 25개, 힌트는 5개씩", async () => {
      calls.length = 0; rows = [];
      const a = await audit([], Array.from({ length: 40 }, (_, i) => [`주제어${String.fromCharCode(0xac00 + i)}`, 1000 - i]));
      assert.equal(a.naver.frozenInput.keywords.length, NAVER_VOLUME_CAP);
      assert.equal((await run(a.naver)).status, "completed"); // 전부 미반환이어도 실패가 아니다
      assert.deepEqual(calls.map(c => c.hints.length), [5, 5, 5, 5, 5]);
    });
    await t.test("한국 시장이 아니면 네이버 작업을 만들지 않는다", async () => {
      await client.domain.update({ where: { id: domain }, data: { market: "en-US" } });
      try { assert.equal((await audit([], [["title search", 100]], "en-US")).naver, null); }
      finally { await client.domain.update({ where: { id: domain }, data: { market: "ko-KR" } }); }
    });
    await t.test("광고 제안 씨앗은 구글 행만 읽는다(네이버 행의 큰 수치가 순서를 바꾸지 않는다)", async () => {
      await client.seoKeyword.create({ data: { domainId: domain, market: "ko-KR", engine: "naver", keyword: "네이버전용", normalizedKeyword: "네이버전용", searchVolume: 9999999 } });
      const seeds = await collectSeeds(owner, domain, []);
      assert.equal(seeds.includes("네이버전용"), false);
      assert.equal(seeds[0], "주제어가"); // 구글 검색량 1위(1000)
    });
  } finally {
    if (pricing === undefined) delete process.env.SEO_VERIFIED_PRICING_JSON; else process.env.SEO_VERIFIED_PRICING_JSON = pricing;
    await client?.$disconnect();
    await server?.stop();
    await db.close();
  }
});
