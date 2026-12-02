/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, __dirname, process, Buffer */
// 유료 지표 3종을 실제 공급사 응답(2026-12-02)으로 검증한다. 합성 응답으로는 '공급사에 데이터 없음'이 전부 '부분 완료'가 되는 결함이 보이지 않았다.
require("../../visibility/__tests__/register.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createRequire } = require("node:module");
const real = require("./fixtures/metrics-real-20261202.json");
const packageDir = process.env.PGLITE_SOCKET_PACKAGE;
const ids = keywords => keywords.map((_, i) => `kw-${i}`);
const input = (keywords, extra = {}) => ({ host: "vestra.ai.kr", market: "ko-KR", engine: "google", keywordIds: ids(keywords), keywords, location: 2410, language: "ko", batchIndex: 0, units: keywords.length, targetPeriod: null, ...extra });
// 2026-12-02에 만든 진단의 대상 기간: 직전 12개월(2025-12 ~ 2026-11)
const PERIOD = { fromYear: 2025, fromMonth: 12, toYear: 2026, toMonth: 11 };

test("실응답 해석: 공급사에 데이터가 없는 값은 기록만 하고 수집 문제로 보지 않는다", () => {
  require.cache[require.resolve("../../prisma.ts")] ??= { exports: { prisma: {} } };
  const { parseAds } = require("../adapters/ads.ts");
  const { parseDifficulty } = require("../adapters/difficulty.ts");
  const { parseDemand } = require("../adapters/demand.ts");
  const { hasCollectionIssue } = require("../adapters/metric-response.ts");
  const ads = parseAds(real.ads50, input(real.keywords50));
  assert.equal(ads.adsMetrics.length, 50);
  assert.equal(ads.adsMetrics.filter(m => m.cpc === null).length, 6);
  assert.ok(ads.adsMetrics.every(m => m.searchVolume !== null && m.adCompetition !== null && m.monthly.length === 12));
  assert.deepEqual(ads.issues, ["no_bid_data"]);
  assert.ok(Buffer.byteLength(JSON.stringify(ads)) < 256 * 1024);
  const difficulty = parseDifficulty(real.difficulty10, input(real.keywords10));
  assert.equal(difficulty.difficulties.length, 10);
  assert.equal(difficulty.difficulties.filter(d => d.difficulty === null).length, 1);
  assert.deepEqual(difficulty.issues, ["no_difficulty_data"]);
  const demand = parseDemand(real.demand10, input(real.keywords10, { targetPeriod: PERIOD }));
  assert.equal(demand.demandPoints.length, 9 * 11); // 키워드 1개는 응답에 없고, 2026-11은 아직 집계 전
  assert.deepEqual(demand.issues, ["latest_months_pending", "missing_keyword"]);
  for (const result of [ads, difficulty, demand]) assert.equal(hasCollectionIssue(result.issues), false);
});
test("진짜 수집 문제는 여전히 수집 문제다(형식 오류·중간 달 누락·많이 누락·빈 응답·엉뚱한 키워드)", () => {
  const { parseAds } = require("../adapters/ads.ts");
  const { parseDifficulty } = require("../adapters/difficulty.ts");
  const { parseDemand } = require("../adapters/demand.ts");
  const { hasCollectionIssue } = require("../adapters/metric-response.ts");
  const clone = v => JSON.parse(JSON.stringify(v));
  const badCpc = clone(real.ads50); badCpc.tasks[0].result[0].cpc = "비쌈";
  assert.ok(parseAds(badCpc, input(real.keywords50)).issues.includes("missing_or_invalid_ads_metric"));
  const noVolume = clone(real.ads50); noVolume.tasks[0].result[0].search_volume = null;
  assert.ok(hasCollectionIssue(parseAds(noVolume, input(real.keywords50)).issues));
  const badDifficulty = clone(real.difficulty10); badDifficulty.tasks[0].result[0].items[0].keyword_difficulty = 101;
  assert.ok(parseDifficulty(badDifficulty, input(real.keywords10)).issues.includes("missing_or_invalid_difficulty"));
  const months = fn => { const d = clone(real.demand10); for (const item of d.tasks[0].result[0].items) item.keyword_info.monthly_searches = item.keyword_info.monthly_searches.filter(fn); return parseDemand(d, input(real.keywords10, { targetPeriod: PERIOD })).issues; };
  assert.ok(months(m => !(m.year === 2026 && m.month === 5)).includes("missing_target_months")); // 중간 달이 빔
  assert.ok(months(m => m.year * 12 + m.month <= 2026 * 12 + 7).includes("missing_target_months")); // 최근 3개월 넘게 빔
  assert.deepEqual(months(m => m.year * 12 + m.month <= 2026 * 12 + 9), ["latest_months_pending", "missing_keyword"]); // 2개월까지는 집계 지연
  const empty = clone(real.difficulty10); empty.tasks[0].result[0].items = [];
  assert.ok(hasCollectionIssue(parseDifficulty(empty, input(real.keywords10)).issues));
  // 공급사 부분 실패: 10개 중 1개만 돌아옴 → 절반 넘게 빠졌으므로 수집 문제
  const mostlyLost = clone(real.difficulty10); mostlyLost.tasks[0].result[0].items = mostlyLost.tasks[0].result[0].items.filter(i => i.keyword_difficulty !== null).slice(0, 1);
  const lost = parseDifficulty(mostlyLost, input(real.keywords10)).issues;
  assert.ok(lost.includes("too_many_missing_keywords") && hasCollectionIssue(lost));
  // 응답 형식 변경: 항목 자체가 사라짐(명시적 null 아님) → 수집 문제
  const noCpcField = clone(real.ads50); for (const r of noCpcField.tasks[0].result) delete r.cpc;
  assert.deepEqual(parseAds(noCpcField, input(real.keywords50)).issues, ["missing_or_invalid_ads_metric"]);
  const noDifficultyField = clone(real.difficulty10); for (const i of noDifficultyField.tasks[0].result[0].items) delete i.keyword_difficulty;
  assert.deepEqual(parseDifficulty(noDifficultyField, input(real.keywords10)).issues, ["missing_or_invalid_difficulty"]);
  // 짧은 대상 기간(3개월)에서 1개월만 온 것은 집계 지연이 아니다
  const short = clone(real.demand10);
  const shortIssues = parseDemand(short, input(real.keywords10, { targetPeriod: { fromYear: 2026, fromMonth: 9, toYear: 2026, toMonth: 11 } })).issues;
  assert.ok(shortIssues.includes("missing_target_months") && !shortIssues.includes("latest_months_pending"));
  const stranger = clone(real.difficulty10); stranger.tasks[0].result[0].items[0].keyword = "요청하지 않은 키워드";
  assert.ok(hasCollectionIssue(parseDifficulty(stranger, input(real.keywords10)).issues));
});

test("isolated PostgreSQL: 운영 설정(호출당 단가)·50개 묶음·실응답으로 예약→실행→저장 — 데이터 없음이 섞여도 세 작업 모두 완료", { skip: !packageDir && "Set PGLITE_SOCKET_PACKAGE for isolated PostgreSQL" }, async () => {
  const runtime = createRequire(path.join(packageDir, "package.json"));
  const { PGlite } = runtime("@electric-sql/pglite");
  const { PGLiteSocketServer } = runtime("@electric-sql/pglite-socket");
  const { PrismaClient } = require("@prisma/client");
  const root = path.resolve(__dirname, "../../..");
  const db = await PGlite.create();
  let client, server;
  const before = [process.env.SEO_VERIFIED_PRICING_JSON, process.env.DATAFORSEO_USD_KRW];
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
    const inputModule = require("../input.ts");
    require.cache[require.resolve("../input.ts")].exports = { ...inputModule, publicHost: async h => h };
    const { scheduleMetricTasks } = require("../metric-scheduling.ts");
    const { claimTask } = require("../tasks.ts");
    const { executeTask } = require("../execute.ts");
    const at = new Date(Date.now() - 1000).toISOString();
    process.env.DATAFORSEO_USD_KRW = "1400";
    process.env.SEO_VERIFIED_PRICING_JSON = JSON.stringify({
      kw_difficulty: { usdPerTask: 0.012, usdPerUnit: 0.00012, verifiedAt: at, markets: ["ko-KR"] },
      kw_demand: { usdPerTask: 0.012, usdPerUnit: 0.00012, verifiedAt: at, markets: ["ko-KR"] },
      kw_ads: { usdPerTask: 0.09, usdPerUnit: 0, verifiedAt: at, markets: ["ko-KR"] },
    });
    const owner = (await client.user.create({ data: { email: "owner@example.test", passwordHash: "x", plan: "pro" } })).id;
    await client.setting.create({ data: { ownerId: owner, budgetMonthly: 100000 } });
    const domain = (await client.domain.create({ data: { ownerId: owner, url: "vestra.ai.kr", market: "ko-KR" } })).id;
    const config = { domainId: domain, runKey: "real", host: "vestra.ai.kr", market: "ko-KR", scope: "research", engines: ["google"], requestedPages: null, autoRankings: false, metricScheduling: "waiting" };
    const audit = await client.seoAudit.create({ data: { domainId: domain, market: "ko-KR", scope: "research", runKey: "real", configHash: "real", frozenConfig: config, createdAt: new Date("2026-12-02T07:03:05Z") } });
    await client.seoTask.create({ data: { auditId: audit.id, ownerId: owner, operation: "keywords_for_site", itemKey: "-", runKey: "real", status: "completed", frozenInput: { host: "vestra.ai.kr", market: "ko-KR" } } });
    for (const [i, keyword] of real.keywords50.entries())
      await client.seoKeyword.create({ data: { domainId: domain, market: "ko-KR", engine: "google", keyword, normalizedKeyword: keyword, searchVolume: 5000 - i, lastAuditId: audit.id } });
    await scheduleMetricTasks(owner, audit.id);
    const tasks = await client.seoTask.findMany({ where: { auditId: audit.id, operation: { startsWith: "kw_" } }, orderBy: [{ operation: "asc" }, { itemKey: "asc" }] });
    const count = op => tasks.filter(t => t.operation === op).length;
    assert.deepEqual([count("kw_ads"), count("kw_difficulty"), count("kw_demand")], [1, 5, 5]);
    // 예약금: 광고 1회(0.09) + 난이도·수요 각 5회(0.0132) = $0.222 → 1.25배 올림. 10개씩 5번이던 때의 $0.582보다 작다.
    const reserved = tasks.reduce((n, t) => n + t.reservedKrw, 0);
    assert.ok(reserved >= 0.222 * 1400 && reserved <= 0.222 * 1400 * 1.25 + tasks.length, `예약금 ${reserved}`);
    const ads = tasks.find(t => t.operation === "kw_ads");
    assert.equal(ads.frozenInput.keywords.length, 50);
    const posted = [];
    const claim = await claimTask(owner, ads.id);
    await executeTask(claim, { post: async (apiPath, body, ctx) => { posted.push({ apiPath, n: body[0].keywords.length }); await ctx.onTask("fixture-ads", real.ads50.cost * 1400, real.ads50); return real.ads50; } });
    assert.deepEqual(posted, [{ apiPath: "keywords_data/google_ads/search_volume/live", n: 50 }]);
    const done = await client.seoTask.findUnique({ where: { id: ads.id } });
    assert.deepEqual([done.status, done.failReason, done.reservedKrw, Math.round(done.costKrw)], ["completed", null, 0, 126]);
    const saved = await client.seoKeyword.findMany({ where: { domainId: domain, engine: "google" } });
    assert.equal(saved.filter(k => k.cpc !== null).length, 44);
    assert.equal(saved.filter(k => k.adCompetition !== null).length, 50);
    assert.equal((await client.costLedger.aggregate({ where: { ownerId: owner, kind: "seo" }, _sum: { krw: true } }))._sum.krw, 126);
    // 난이도·월별 수요도 실응답이 있는 묶음(검색량 하위 10개 = 마지막 묶음)을 끝까지 실행한다.
    for (const [operation, response, apiPath] of [["kw_difficulty", real.difficulty10, "dataforseo_labs/google/bulk_keyword_difficulty/live"], ["kw_demand", real.demand10, "dataforseo_labs/google/historical_search_volume/live"]]) {
      const task = tasks.find(t => t.operation === operation && t.itemKey === "2410:4");
      assert.deepEqual(task.frozenInput.keywords, real.keywords10);
      const c = await claimTask(owner, task.id);
      await executeTask(c, { post: async (p, body, ctx) => { assert.equal(p, apiPath); await ctx.onTask(`fixture-${operation}`, response.cost * 1400, response); return response; } });
      const row = await client.seoTask.findUnique({ where: { id: task.id } });
      assert.deepEqual([row.status, row.failReason, row.reservedKrw], ["completed", null, 0], operation);
      assert.ok(row.resultCheckpoint.issues.length > 0, `${operation}: 데이터 없음 사유는 기록으로 남는다`);
    }
    assert.equal(await client.seoDemandPoint.count({ where: { domainId: domain } }), 9 * 11);
    assert.equal((await client.seoKeyword.findMany({ where: { domainId: domain, difficulty: { not: null } } })).length, 9);
  } finally {
    for (const [i, key] of ["SEO_VERIFIED_PRICING_JSON", "DATAFORSEO_USD_KRW"].entries()) { if (before[i] === undefined) delete process.env[key]; else process.env[key] = before[i]; }
    await client?.$disconnect();
    await server?.stop();
    await db.close();
  }
});
