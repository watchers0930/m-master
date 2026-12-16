/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, process, crypto */
// 정기 재진단 견적(minteq 설계 §3.5·§7 '재진단 견적') — 실DB(PGlite) + 라우트 직접 호출. 공급자·네이버 호출 없음.
// 계약: 단가 없음 → cost_unknown(0원으로 만들지 않음), 기준 진단 없음 → no_base_audit, 다중 도메인 합계의 complete 플래그,
// 계획 공용성(plannedOperations = buildPlans)은 planned-operations.test.cjs. DB 쓰기 없음.
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setupAdsDb, request } = require('../../ads/__tests__/fixtures/ads-db.cjs');
const packageDir = process.env.PGLITE_SOCKET_PACKAGE;

const PRICED = ['onpage_instant', 'onpage_crawl', 'labs_ranked', 'keywords_for_site', 'serp_google', 'serp_naver'];
const pricing = (ops, verifiedAt = new Date().toISOString()) =>
  JSON.stringify(Object.fromEntries(ops.map((op) => [op, { usdPerUnit: 0.01, verifiedAt, markets: ['ko-KR'] }])));

test('재진단 견적 on a real database', { skip: !packageDir && 'Set PGLITE_SOCKET_PACKAGE' }, async (t) => {
  const env = await setupAdsDb(packageDir);
  const prev = process.env.SEO_VERIFIED_PRICING_JSON;
  try {
    const { client, session } = env;
    const route = require('../../../app/api/seo/reaudit/quote/route.ts');
    const { estimate } = require('../budget.ts');
    const quote = async (who = 'owner') => { session.user = who; const res = await route.GET(request('GET', '/api/seo/reaudit/quote')); return { status: res.status, body: await res.json() }; };
    const d1 = (await client.domain.create({ data: { ownerId: 'owner', url: 'a.example.com' } })).id;
    const d2 = (await client.domain.create({ data: { ownerId: 'owner', url: 'b.example.com' } })).id;
    const dx = (await client.domain.create({ data: { ownerId: 'other', url: 'x.example.com' } })).id;
    const kw = await client.seoKeyword.create({ data: { domainId: d1, market: 'ko-KR', engine: 'google', keyword: '꽃배달', normalizedKeyword: '꽃배달' } });
    const audit = (domainId, scope, status, frozenConfig, at) => client.seoAudit.create({ data: { domainId, scope, status, runKey: crypto.randomUUID(), configHash: 'c', frozenConfig, createdAt: at } });
    await audit(d1, 'research', 'completed', { engines: ['google'] }, new Date('2026-12-01T00:00:00Z'));
    await audit(d1, 'full', 'partial', { mode: 'instant', paths: ['/', '/a'], engines: ['google'], keywordIds: [kw.id, 'gone'] }, new Date('2026-12-10T00:00:00Z'));
    await audit(d1, 'full', 'failed', { mode: 'crawl' }, new Date('2026-12-12T00:00:00Z')); // 실패 진단은 기준이 아니다
    await audit(dx, 'full', 'completed', { mode: 'instant' }, new Date('2026-12-10T00:00:00Z'));

    const counts = () => Promise.all([client.seoAudit.count(), client.seoTask.count(), client.seoKeyword.count(), client.auditLog.count(), client.costLedger.count()]);
    const before = await counts();

    await t.test('단가 없음 → cost_unknown(금액 null), 기준 진단 없음 → no_base_audit, complete false', async () => {
      process.env.SEO_VERIFIED_PRICING_JSON = '{}';
      const r = await quote();
      assert.equal(r.status, 200);
      const [a, b] = r.body.data.domains;
      assert.deepEqual([a.domainId, a.status, a.estimateKrw, b.domainId, b.status, b.baseAuditId], [d1, 'cost_unknown', null, d2, 'no_base_audit', null]);
      assert.ok(a.unknownReason);
      assert.deepEqual(r.body.data.total, { ...r.body.data.total, estimateKrw: null, complete: false });
      assert.equal(r.body.data.domains.some((d) => d.domainId === dx), false, '다른 소유자 도메인 제외');
      // 30일 지난 단가도 미확인(과거 실측을 현재 가격으로 쓰지 않는다)
      process.env.SEO_VERIFIED_PRICING_JSON = pricing(PRICED, new Date(Date.now() - 31 * 864e5).toISOString());
      assert.equal((await quote()).body.data.domains[0].status, 'cost_unknown');
    });

    await t.test('단가 있음 → 기준 진단 설정(full·partial, 남은 키워드)대로 작업별 금액, 합계 = ok 도메인만, complete는 전부 ok일 때만', async () => {
      process.env.SEO_VERIFIED_PRICING_JSON = pricing(PRICED);
      const r = (await quote()).body.data;
      const a = r.domains[0];
      assert.equal(a.status, 'ok');
      assert.deepEqual(a.basis.map((b) => [b.operation, b.units]), [['onpage_instant', 2], ['labs_ranked', 100], ['keywords_for_site', 1], ['serp_google', 1]]);
      const expected = estimate('onpage_instant', 2) + estimate('labs_ranked', 100) + estimate('keywords_for_site', 1) + estimate('serp_google', 1);
      assert.equal(a.estimateKrw, expected);
      assert.ok(a.excluded[0].includes('네이버 검색량'));
      assert.equal(r.total.estimateKrw, expected);
      assert.equal(r.total.complete, false, 'd2(기준 진단 없음)가 있어 완전하지 않다');
      await audit(d2, 'research', 'completed', {}, new Date());
      const all = (await quote()).body.data;
      assert.deepEqual([all.domains[1].status, all.total.complete], ['ok', true]);
      assert.equal(all.total.estimateKrw, expected + all.domains[1].estimateKrw);
      process.env.SEO_VERIFIED_PRICING_JSON = pricing(PRICED.filter((op) => op !== 'serp_google'));
      const mixed = (await quote()).body.data;
      assert.deepEqual([mixed.domains[0].status, mixed.domains[1].status, mixed.total.complete], ['cost_unknown', 'ok', false]);
      assert.equal(mixed.total.estimateKrw, mixed.domains[1].estimateKrw, '확인된 도메인만 더한다');
    });

    await t.test('고른 키워드가 모두 지워졌으면 금액을 만들지 않는다, 미로그인 401, DB 쓰기 없음', async () => {
      await client.seoKeyword.delete({ where: { id: kw.id } });
      process.env.SEO_VERIFIED_PRICING_JSON = pricing(PRICED);
      const a = (await quote()).body.data.domains[0];
      assert.deepEqual([a.status, a.estimateKrw], ['cost_unknown', null]);
      assert.equal((await quote(null)).status, 401);
      const after = await counts();
      assert.deepEqual(after.slice(1), [before[1], before[2] - 1, before[3], before[4]], '작업·원장·로그 쓰기 없음(키워드는 이 테스트가 지운 1건만)');
    });
  } finally {
    if (prev === undefined) delete process.env.SEO_VERIFIED_PRICING_JSON; else process.env.SEO_VERIFIED_PRICING_JSON = prev;
    await env.close();
  }
});
