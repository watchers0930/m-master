/* eslint-disable @typescript-eslint/no-require-imports, no-undef */
require("../../visibility/__tests__/register.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { rankVerdict, rankSummary } = require("../rank-evidence.ts");
const { rankingListSchema, overviewSchema } = require("../../../schemas/seo.ts");
const { serpRequest } = require("../adapters/serp.ts");
const { saveRankings } = require("../rankings.ts");

test("rank evidence preserves source, page count and returned range", () => {
  const base = { source: "serp", status: "not_found_in_range", rank: null, requestedPages: 1, returnedRange: 7 };
  for (const range of [7, 8, 9, 10]) assert.equal(rankVerdict({ ...base, returnedRange: range }), "outside");
  for (const range of [0, null]) assert.equal(rankVerdict({ ...base, returnedRange: range }), "unverified");
  for (const pages of [null, 2]) assert.equal(rankVerdict({ ...base, status: "ranked", rank: 8, requestedPages: pages }), "unverified");
  assert.equal(rankVerdict({ ...base, source: "labs" }), "labs");
  assert.equal(rankVerdict({ ...base, status: "no_result" }), "inconclusive");
  assert.equal(rankVerdict({ ...base, status: "ranked" }), "inconclusive");
  assert.equal(rankVerdict({ ...base, status: "ranked", rank: 8 }), "inside");
});

test("summary distinguishes direct observations, labs and missing records", () => {
  const row = { keywordId: "a", verdict: "outside", capturedAt: "2026-01-01T00:00:00.000Z", returnedRange: 7 };
  const result = rankSummary(["a", "b", "c"], [row, { ...row, keywordId: "b", verdict: "labs" }]);
  assert.equal(result.outside, 1); assert.equal(result.labsOnly, 1); assert.equal(result.unmeasured, 1);
  assert.deepEqual(result.checkedRange, { min: 7, max: 7 });
});

test("latest rejects history-only filters before date defaults", () => {
  const domainId = "clh1h2h3h0000abcdefghijklm";
  assert.equal(rankingListSchema.safeParse({ domainId, view: "latest" }).success, true);
  for (const key of ["from", "to", "keywordId"]) assert.equal(rankingListSchema.safeParse({ domainId, view: "latest", [key]: key === "keywordId" ? domainId : "2026-01-01" }).success, false);
  assert.equal(overviewSchema.safeParse({ domainId, extra: "x" }).success, false);
});

test("both SERP requests and stored observations agree on one requested page", async () => {
  for (const engine of ["google", "naver"]) {
    const pages = serpRequest({ engine, market: "ko-KR", keyword: "test" }).body[0].max_crawl_pages;
    let saved;
    const tx = { seoRanking: { createMany: async ({ data }) => { saved = data[0]; } }, $executeRaw: async () => 0 };
    await saveRankings(tx, "domain", "audit", "ko-KR", "run", [{ keywordId: "keyword", row: { engine, source: "serp", status: "no_result", rank: null, rankAbsolute: null, matchedUrl: null, returnedRange: null, sourceObservedAt: null } }], new Date());
    assert.equal(pages, 1); assert.equal(saved.requestedPages, pages);
  }
});

test('유료 요청 멱등키는 도메인별로 보관: 부품이 다시 만들어져도(A→B→A) 같은 키, 도메인끼리는 분리(코덱스 HIGH)', () => {
  const { attemptSlot } = require('../../../app/(dashboard)/seo-audit/hooks/use-keyword-actions.ts');
  const a1 = attemptSlot('domA:research');
  a1.current = { signature: 's', runKey: 'k-a' };
  assert.equal(attemptSlot('domA:research').current.runKey, 'k-a', '다시 만든 슬롯도 같은 키');
  assert.equal(attemptSlot('domB:research').current, null, '다른 도메인과 공유하지 않는다');
  assert.equal(attemptSlot('domA:refresh').current, null, '리서치와 순위 갱신은 분리');
  attemptSlot('domA:research').current = null;
  assert.equal(attemptSlot('domA:research').current, null, '확인된 실행 뒤에는 지운다');
});
