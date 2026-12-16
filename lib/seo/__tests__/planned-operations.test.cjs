/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, process */
// plannedOperations(minteq 설계 §1.2 — buildPlans와 재진단 견적 공용, 부작용 없음): 순위 작업을 뺀 계획이 buildPlans와 똑같고 DB에 쓰지 않는다.
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
require.cache[require.resolve('../../auth.ts')] = { exports: {} };
require.cache[require.resolve('../../prisma.ts')] = { exports: { prisma: {} } };

const PRICED = ['onpage_instant', 'onpage_crawl', 'labs_ranked', 'keywords_for_site', 'serp_google', 'serp_naver'];
const pricing = (ops, verifiedAt = new Date().toISOString()) =>
  JSON.stringify(Object.fromEntries(ops.map((op) => [op, { usdPerUnit: 0.01, verifiedAt, markets: ['ko-KR'] }])));

test('plannedOperations는 buildPlans(순위 제외)와 같은 작업·단위를 만든다(부작용 없음)', async () => {
  const prev = process.env.SEO_VERIFIED_PRICING_JSON;
  process.env.SEO_VERIFIED_PRICING_JSON = pricing(PRICED);
  try {
    const { plannedOperations, buildPlans, taskPlan } = require('../plan.ts');
    const tx = { seoKeyword: { findMany: async () => [], count: async () => 0, create: async () => { throw new Error('쓰기 금지'); } } };
    for (const config of [
      { domainId: 'd', host: 'a.com', market: 'ko-KR', scope: 'full', mode: 'instant', paths: ['/', '/b'], engines: ['google'], autoRankings: true },
      { domainId: 'd', host: 'a.com', market: 'ko-KR', scope: 'technical', mode: 'crawl', engines: ['google'] },
      { domainId: 'd', host: 'a.com', market: 'ko-KR', scope: 'research', keywords: ['꽃'], engines: ['google'] },
    ]) {
      const built = await buildPlans(tx, 'owner', config, 'pro');
      const planned = plannedOperations(config, 0).map((o) => taskPlan(o.operation, o.itemKey, o.input, o.units));
      assert.deepEqual(planned, built);
    }
    const ops = plannedOperations({ host: 'a.com', market: 'ko-KR', scope: 'technical', engines: ['google', 'naver'] }, 2);
    assert.deepEqual(ops.map((o) => o.operation), ['onpage_instant', 'serp_google', 'serp_naver', 'serp_google', 'serp_naver'], '고른 키워드 × 엔진');
  } finally {
    if (prev === undefined) delete process.env.SEO_VERIFIED_PRICING_JSON; else process.env.SEO_VERIFIED_PRICING_JSON = prev;
  }
});
