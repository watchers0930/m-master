/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, process */
require("../../visibility/__tests__/register.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
require.cache[require.resolve("../../prisma.ts")] = { exports: { prisma: {} } };
require.cache[require.resolve("../../auth.ts")] = { exports: {} };
const { estimate } = require("../budget.ts");
const { METRIC_BATCH, NEW_METRIC_KEYWORD_CAP } = require("../adapters/metric-contract.ts");
const now = () => new Date(Date.now() - 1000).toISOString();
function withPricing(config, rate, fn) {
  const before = [process.env.SEO_VERIFIED_PRICING_JSON, process.env.DATAFORSEO_USD_KRW];
  process.env.SEO_VERIFIED_PRICING_JSON = JSON.stringify(config); process.env.DATAFORSEO_USD_KRW = String(rate);
  try { return fn(); } finally {
    for (const [i, key] of ["SEO_VERIFIED_PRICING_JSON", "DATAFORSEO_USD_KRW"].entries()) { if (before[i] === undefined) delete process.env[key]; else process.env[key] = before[i]; }
  }
}
// 2026-12-02 실측(location 2410): 난이도·월별 수요 1개 $0.01212 / 10개 $0.0132, 광고 지표 1개·10개·50개 모두 $0.09
const MEASURED = { kw_difficulty: [[1, 0.01212], [10, 0.0132]], kw_demand: [[1, 0.01212], [10, 0.0132]], kw_ads: [[1, 0.09], [10, 0.09], [50, 0.09]] };
const PRICING = () => ({
  kw_difficulty: { usdPerTask: 0.012, usdPerUnit: 0.00012, verifiedAt: now(), markets: ["ko-KR"] },
  kw_demand: { usdPerTask: 0.012, usdPerUnit: 0.00012, verifiedAt: now(), markets: ["ko-KR"] },
  kw_ads: { usdPerTask: 0.09, usdPerUnit: 0, verifiedAt: now(), markets: ["ko-KR"] },
  legacy: { usdPerUnit: 0.006, verifiedAt: now(), markets: ["ko-KR"] },
});

test("호출당+단위당 단가: 예약금이 실측 비용 이상이고 1.25배를 넘지 않는다(올림 1원 허용)", () => withPricing(PRICING(), 1400, () => {
  for (const [operation, points] of Object.entries(MEASURED)) for (const [units, usd] of points) {
    const actual = usd * 1400, reserve = estimate(operation, units);
    assert.ok(reserve >= actual, `${operation} ${units}: 예약 ${reserve} < 실측 ${actual}`);
    assert.ok(reserve <= actual * 1.25 + 1, `${operation} ${units}: 예약 ${reserve}가 실측의 1.25배 초과`);
  }
  assert.equal(estimate("legacy", 10), Math.ceil(0.06 * 1400 * 1.25)); // 호출당 금액이 없는 기존 설정은 그대로
}));
test("잘못된 단가 설정은 추정 없이 거절한다(0원·음수·호출당 금액이 숫자가 아님·검증일 만료)", () => {
  const bad = [
    { usdPerUnit: 0 }, { usdPerTask: 0, usdPerUnit: 0 }, { usdPerTask: -1, usdPerUnit: 0.1 }, { usdPerTask: 0.09, usdPerUnit: -0.1 },
    { usdPerTask: "0.09", usdPerUnit: 0 }, { usdPerTask: 0.09 }, { usdPerTask: Infinity, usdPerUnit: 0 },
    // 명시적 null(NaN·Infinity를 JSON으로 만든 결과 포함)은 고정비를 조용히 지우지 않고 거절한다 — 단위당 금액이 양수여도.
    { usdPerTask: null, usdPerUnit: 0.00012 }, { usdPerTask: NaN, usdPerUnit: 0.00012 }, { usdPerTask: Infinity, usdPerUnit: 0.00012 },
    { usdPerTask: 0.09, usdPerUnit: 0, verifiedAt: new Date(Date.now() - 31 * 86400000).toISOString() },
  ];
  for (const price of bad) withPricing({ op: { verifiedAt: now(), markets: ["ko-KR"], ...price } }, 1400, () => assert.throws(() => estimate("op", 10), JSON.stringify(price)));
});
test("묶음 크기: 광고 지표는 상한까지 한 번에(호출당 고정 과금), 난이도·월별 수요는 10개씩", () => {
  assert.deepEqual(METRIC_BATCH, { kw_difficulty: 10, kw_demand: 10, kw_ads: NEW_METRIC_KEYWORD_CAP });
});
