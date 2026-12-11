/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, process, Buffer */
// 이미지 확장소재 등록 API(POST /api/ads/groups/[id]/extensions/images) — 실DB(PGlite) + 가짜 네이버(/ncc/ad-extensions/create: filename 없음 4515, 640 아님 4514).
// 검사 위반은 네이버 쓰기 0, 등록은 원장 경유 1회, DB에는 해시만, 다시 누르면 exists, 멈춘 이미지 등록도 '풀기'로 푼다.
require('../../visibility/__tests__/register.cjs');
require.cache[require.resolve('../../net/safe-fetch.ts')] = { exports: { safeFetch: (...a) => globalThis.fetch(...a) } };
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { request } = require('./fixtures/ads-db.cjs');
const { setupApplyEnv } = require('./fixtures/apply-env.cjs');
const packageDir = process.env.PGLITE_SOCKET_PACKAGE;

const SITE = 'https://vestra.ai.kr';
const png = (w, h, seed = 0) => {
  const b = Buffer.alloc(200, seed);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(b, 0);
  b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'ascii'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
  return b.toString('base64');
};
const URLS = [`${SITE}/renewal/rights`, `${SITE}/renewal/jeonse`, `${SITE}/renewal/monitoring`];
const SUB = { type: 'IMAGE_SUB_LINKS', items: URLS.map((final, i) => ({ name: ['권리분석', '전세위험진단', '등기감시'][i], final, image: png(640, 640, i + 1) })) };

test('image ad extensions: validate before Naver, register once via /create, hashes only in DB, exists on repeat, release works', { skip: !packageDir && 'Set PGLITE_SOCKET_PACKAGE' }, async (t) => {
  const a = await setupApplyEnv(packageDir);
  const { env, naver, approved, apply } = a;
  const { client } = env;
  const route = require('../../../app/api/ads/groups/[id]/extensions/images/route.ts');
  const extRoute = require('../../../app/api/ads/groups/[id]/extensions/route.ts');
  const ctx = (id) => ({ params: Promise.resolve({ id }) });
  const post = (id, body) => a.call(() => route.POST(request('POST', `/api/ads/groups/${id}/extensions/images`, body), ctx(id)));
  const release = (id, type) => a.call(() => extRoute.DELETE(request('DELETE', `/api/ads/groups/${id}/extensions?type=${type}`), ctx(id)));
  const creates = () => naver.state.calls.filter((c) => c.method === 'POST' && c.path === '/ncc/ad-extensions/create').length;
  for (const u of URLS) naver.state.site.set(u, { status: 200, body: '<title>ok</title>' });
  try {
    const p = await approved();
    assert.equal((await apply(p.id)).body.data.status, 'applied');
    const [g1, g2] = await client.adGroup.findMany({ where: { proposalId: p.id }, orderBy: { name: 'asc' } });

    await t.test('bad images, bad links and bad shapes are rejected with zero Naver writes', async () => {
      const before = creates();
      const big = await post(g1.id, { type: 'POWER_LINK_IMAGE', image: png(1024, 1024) });
      assert.deepEqual([big.status, big.body.error.code], [422, 'ads_image_invalid']);
      const dup = await post(g1.id, { ...SUB, items: SUB.items.map((x) => ({ ...x, image: png(640, 640, 9) })) });
      assert.deepEqual([dup.status, dup.body.error.code], [422, 'ads_image_invalid']);
      const longName = await post(g1.id, { ...SUB, items: [{ ...SUB.items[0], name: '권리분석서비스안내' }, ...SUB.items.slice(1)] });
      assert.deepEqual([longName.status, longName.body.error.code], [422, 'extension_invalid']);
      const other = await post(g1.id, { ...SUB, items: [{ ...SUB.items[0], final: 'https://evil.example/x' }, ...SUB.items.slice(1)] });
      assert.deepEqual([other.status, other.body.error.code], [422, 'extension_invalid']);
      const dead = await post(g1.id, { ...SUB, items: [{ ...SUB.items[0], final: `${SITE}/nope` }, ...SUB.items.slice(1)] });
      assert.deepEqual([dead.status, dead.body.error.code], [422, 'sub_link_unreachable']);
      const two = await post(g1.id, { ...SUB, items: SUB.items.slice(0, 2) });
      assert.equal(two.status, 400);
      const extra = await post(g1.id, { type: 'POWER_LINK_IMAGE', image: png(640, 640), evil: 1 });
      assert.equal(extra.status, 400, 'strict 스키마');
      assert.equal(creates(), before);
      assert.equal(await client.adExtension.count(), 0);
    });

    await t.test('sub-link images register once through the ledger; the mirror stores hashes, not images; again = exists', async () => {
      const r = await post(g1.id, SUB);
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.deepEqual([r.body.data.outcome.type, r.body.data.outcome.result], ['IMAGE_SUB_LINKS', 'created']);
      const sent = naver.state.calls.filter((c) => c.path === '/ncc/ad-extensions/create').at(-1);
      assert.ok(sent.body.adExtension.every((x) => /^data:image\/png;filename:[^;,]+;base64,/.test(x.imagePath)), 'filename 포함 data URI');
      const row = await client.adExtension.findFirstOrThrow({ where: { parentNaverId: g1.naverId, type: 'IMAGE_SUB_LINKS' } });
      assert.equal(row.status, 'created');
      assert.ok(!JSON.stringify(row.content).includes('base64') && row.content.every((x) => /^[0-9a-f]{64}$/.test(x.sha256)));
      const log = await client.adOperationLog.findFirstOrThrow({ where: { path: '/ncc/ad-extensions/create' } });
      assert.equal(log.status, 'ok');
      const before = creates();
      const again = await post(g1.id, SUB);
      assert.deepEqual([again.status, again.body.data.outcome.result], [200, 'exists']);
      assert.equal(creates(), before, '다시 눌러도 네이버 POST 없음');
      assert.equal((await a.audits('ads.extension_create')).filter((x) => x.payload?.image === true).length, 2);
    });

    await t.test('power-link image registers on another group', async () => {
      const r = await post(g2.id, { type: 'POWER_LINK_IMAGE', image: png(640, 640, 5) });
      assert.deepEqual([r.status, r.body.data.outcome.result], [200, 'created']);
      const made = naver.state.extensions.find((e) => e.ownerId === g2.naverId && e.type === 'POWER_LINK_IMAGE');
      assert.ok(made && made.adExtension.imagePath.startsWith('/fake/'));
    });

    await t.test('a stuck image claim (creating > 10 min, nothing on Naver) can be released, then registered again', async () => {
      await client.adExtension.create({ data: { ownerId: g2.ownerId, adAccountId: g2.adAccountId, parentNaverId: g2.naverId, type: 'IMAGE_SUB_LINKS', content: [], claimedAt: new Date(Date.now() - 11 * 60_000) } });
      const rel = await release(g2.id, 'IMAGE_SUB_LINKS');
      assert.deepEqual([rel.status, rel.body.data.result], [200, 'released'], JSON.stringify(rel.body));
      const r = await post(g2.id, SUB);
      assert.deepEqual([r.status, r.body.data.outcome.result], [200, 'created']);
    });
  } finally {
    await env.close();
  }
});
