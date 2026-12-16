/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, URL */
// 소재 도착 경로(12-16): 경로만 받고 도메인은 비즈채널 주소, UTM은 서버 고정. 위조 입력은 스키마·finalUrl 두 곳에서 막는다.
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
// reconcile.ts가 http.ts(세션)를 끌어오므로 apply.test.cjs와 같이 세션·DB를 함정으로 바꾼다(불리면 실패)
const trap = new Proxy({}, { get: () => { throw new Error('db must not be touched'); } });
require.cache[require.resolve('../../auth.ts')] = { exports: { requireSession: async () => { throw new Error('Unauthorized'); } } };
require.cache[require.resolve('../../prisma.ts')] = { exports: { prisma: trap } };
const { finalUrl, LANDING_PATH_RE } = require('../landing-path.ts');
const { proposalPayloadInputSchema } = require('../../../schemas/ads-proposal.ts');
const { checkPayload } = require('../proposal-check.ts');

test('finalUrl: 경로 없으면 비즈채널 주소 그대로(UTM 없음 — 기존 소재와 같음)', () => {
  assert.equal(finalUrl('https://vestra.ai.kr', undefined, 'grp-1'), 'https://vestra.ai.kr');
});
test('finalUrl: 비즈채널 도메인 + 경로 + UTM', () => {
  const u = new URL(finalUrl('https://vestra.ai.kr', '/renewal/rights', 'grp-a001-01-000000076279847'));
  assert.equal(u.origin + u.pathname, 'https://vestra.ai.kr/renewal/rights');
  assert.equal(u.searchParams.get('utm_source'), 'naver');
  assert.equal(u.searchParams.get('utm_medium'), 'cpc');
  assert.equal(u.searchParams.get('utm_campaign'), 'minteq');
  assert.equal(u.searchParams.get('utm_content'), 'grp-a001-01-000000076279847');
});
test('경로 위조: 다른 도메인·스킴·상위 경로·쿼리는 거부', () => {
  for (const bad of ['//evil.com/x', 'https://evil.com', 'renewal', '/a/../b', '/..', '/a?x=1', '/a#b', '/a b', '/\\evil.com', '/%2F%2Fevil.com/..']) {
    assert.equal(LANDING_PATH_RE.test(bad) && !bad.includes('..'), false, bad);
    assert.throws(() => finalUrl('https://vestra.ai.kr', bad, 'g'), /invalid_landing_path/, bad);
  }
  for (const ok of ['/', '/renewal/rights', '/renewal/jeonse', '/a-b_c.d~e/%EC%A0%84']) assert.ok(LANDING_PATH_RE.test(ok), ok);
});
test('스키마: 소재 landingPath는 선택이고 형식이 틀리면 거부', () => {
  const base = { groups: [{ name: 'g', bidAmt: 100, keywords: [], creatives: [{ headline: 'h', description: 'd' }] }] };
  assert.ok(proposalPayloadInputSchema.safeParse(base).success);
  base.groups[0].creatives[0].landingPath = '/renewal/rights';
  assert.ok(proposalPayloadInputSchema.safeParse(base).success);
  base.groups[0].creatives[0].landingPath = 'https://evil.com/';
  assert.equal(proposalPayloadInputSchema.safeParse(base).success, false);
});
test('키워드 0개: 그룹 확장 편집만 허용, 새 캠페인·LLM은 문제로 보고 · landingPath는 정규화에서 살아남는다', () => {
  const caps = { maxBid: 1000, dailyCapKrw: 10000, totalBudgetKrw: 100000 };
  const shape = { groups: [{ name: 'g', bidAmt: 100, keywords: [], creatives: [{ headline: 'h', description: 'd', landingPath: '/renewal/rights' }] }] };
  const ext = checkPayload(shape, { kind: 'extend_group', caps, stats: [], source: 'edit' });
  assert.equal(ext.problems.filter((p) => p.path.endsWith('.keywords')).length, 0, JSON.stringify(ext.problems));
  assert.equal(ext.payload.groups[0].creatives[0].landingPath, '/renewal/rights');
  const camp = checkPayload(shape, { kind: 'new_campaign', caps, stats: [], source: 'edit' });
  assert.ok(camp.problems.some((p) => p.path.endsWith('.keywords')));
  const llm = checkPayload(shape, { kind: 'extend_group', caps, stats: [], source: 'llm' });
  assert.ok(llm.problems.some((p) => p.path.endsWith('.keywords')));
});
test('불확실 대조(codex HIGH): 문구가 같아도 도착 주소가 다르거나 모르면 채택하지 않는다', async () => {
  const { findAds } = require('../reconcile.ts');
  const url = 'https://vestra.ai.kr/renewal/rights?utm_source=naver&utm_medium=cpc&utm_campaign=minteq&utm_content=grp-a001-01-000000000000001';
  const ad = (id, pc, mobile) => ({ nccAdId: `nad-a001-01-00000000000000${id}`, nccAdgroupId: 'grp-a001-01-000000000000001', type: 'TEXT_45', userLock: true,
    ad: { headline: '근저당 얼마인지 보셨나요?', description: '설명', ...(pc ? { pc: { final: pc } } : {}), ...(mobile ? { mobile: { final: mobile } } : {}) } });
  const client = { get: async () => [ad(1, 'https://vestra.ai.kr', 'https://vestra.ai.kr'), ad(2, url, url), ad(3, url, 'https://vestra.ai.kr/old'), ad(4)] };
  const ids = await findAds(client, 'grp-a001-01-000000000000001', { headline: '근저당 얼마인지 보셨나요?', description: '설명' }, new Set(), url);
  assert.deepEqual(ids, ['nad-a001-01-000000000000002']);
  const legacy = await findAds(client, 'grp-a001-01-000000000000001', { headline: '근저당 얼마인지 보셨나요?', description: '설명' }, new Set(), 'https://vestra.ai.kr');
  assert.deepEqual(legacy, ['nad-a001-01-000000000000001'], '경로 없는 기존 소재는 비즈채널 주소로 대조(끝 / 차이 무시)');
});
test('codex 2차: 쿼리 순서만 다르면 같은 소재, LLM 출력의 엉뚱한 landingPath는 버린다', async () => {
  const { findAds } = require('../reconcile.ts');
  const { proposalLlmOutputSchema } = require('../../../schemas/ads-proposal.ts');
  const url = 'https://vestra.ai.kr/renewal/rights?utm_source=naver&utm_medium=cpc';
  const swapped = 'https://vestra.ai.kr/renewal/rights?utm_medium=cpc&utm_source=naver';
  const client = { get: async () => [{ nccAdId: 'nad-a001-01-000000000000009', nccAdgroupId: 'grp-a001-01-000000000000001', type: 'TEXT_45', userLock: true,
    ad: { headline: 'h', description: 'd', pc: { final: swapped }, mobile: { final: swapped } } }] };
  assert.deepEqual(await findAds(client, 'grp-a001-01-000000000000001', { headline: 'h', description: 'd' }, new Set(), url), ['nad-a001-01-000000000000009']);
  assert.deepEqual(await findAds(client, 'grp-a001-01-000000000000001', { headline: 'h', description: 'd' }, new Set(), 'https://vestra.ai.kr/renewal/rights/'), [], '끝 / 는 다른 자원');
  const llm = proposalLlmOutputSchema.safeParse({ groups: [{ name: 'g', bidAmt: 100, keywords: [], creatives: [{ headline: 'h', description: 'd', landingPath: 'https://evil.com' }] }] });
  assert.ok(llm.success);
  assert.equal(llm.data.groups[0].creatives[0].landingPath, undefined);
});
test('공용 UTM 모듈로 옮긴 뒤에도 광고 최종 URL은 같다(순서·값)', () => {
  assert.equal(finalUrl('https://vestra.ai.kr', '/renewal/rights', 'grp-1'),
    'https://vestra.ai.kr/renewal/rights?utm_source=naver&utm_medium=cpc&utm_campaign=minteq&utm_content=grp-1');
});
