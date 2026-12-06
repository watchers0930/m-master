/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, __dirname, process */
// 4.5단계 전환 추적 — 실DB(PGlite) + 가짜 네이버·가짜 사이트: 입력 검증, 저장, 설치 확인(실운영 베스트라 HTML 12-06), 키 변경 시 결과 초기화, IDOR.
require('../../visibility/__tests__/register.cjs');
// 실제 네트워크 대신 가짜 네이버·가짜 사이트(전역 fetch)를 쓴다 — 연결 시점 주소 검사는 lib/net 테스트(safe-fetch.test.cjs)가 따로 본다.
require.cache[require.resolve('../../net/safe-fetch.ts')] = { exports: { safeFetch: (...a) => globalThis.fetch(...a) } };
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { setupAdsDb, request } = require('./fixtures/ads-db.cjs');
const { fakeNaver } = require('./fixtures/fake-naver.cjs');
const packageDir = process.env.PGLITE_SOCKET_PACKAGE;
const CID = '1234567';
const KEY = '0100000000aaaaaaaabbbbbbbbccccccccdddd1a2b', SECRET_KEY = 'AQAAAADsecretvalueSECRETVALUE9z8y==';
const SITE = { nccBusinessChannelId: 'bsn-a001-00-000000015361946', channelTp: 'SITE', name: '베스트라', channelKey: 'https://vestra.ai.kr', pcInspectStatus: 'APPROVED', mobileInspectStatus: 'APPROVED', status: 'ELIGIBLE' };
const VESTRA_HTML = fs.readFileSync(path.join(__dirname, 'fixtures/vestra-home-20261206.html'), 'utf8');
const WCS = 's_125a653948c7';

test('ads conversion tracking on a real database', { skip: !packageDir && 'Set PGLITE_SOCKET_PACKAGE' }, async (t) => {
  const env = await setupAdsDb(packageDir);
  try {
    const { db, session } = env;
    const naver = fakeNaver();
    naver.state.keys.set(CID, { apiKey: KEY, secretKey: SECRET_KEY });
    naver.state.channels.push(SITE);
    env.useFetch(naver.fn);
    const list = require('../../../app/api/ads/accounts/route.ts');
    const one = require('../../../app/api/ads/accounts/[id]/route.ts');
    const call = async (fn) => { const res = await fn(); const text = await res.text(); assert.equal(text.includes(SECRET_KEY), false); return { status: res.status, body: JSON.parse(text) }; };
    const created = await call(() => list.POST(request('POST', '/api/ads/accounts', { customerId: CID, apiKey: KEY, secretKey: SECRET_KEY, label: '베스트라' })));
    assert.equal(created.status, 201);
    const id = created.body.data.account.id;
    await db.exec(`UPDATE ad_accounts SET business_channel_id = '${SITE.nccBusinessChannelId}'`);
    const patch = (body, who = 'owner') => { session.user = who; return call(() => one.PATCH(request('PATCH', `/api/ads/accounts/${id}`, body), { params: Promise.resolve({ id }) })); };
    const page = (body, status = 200) => naver.state.site.set('https://vestra.ai.kr/', { status, body });
    const row = async () => (await db.query('SELECT wcs_key, conversion_types, tracking_check FROM ad_accounts')).rows[0];

    await t.test('입력 검증: 형식 틀린 키·없는 유형·중복·10개 초과는 400, 아무것도 저장 안 함', async () => {
      for (const body of [
        { action: 'set_tracking', wcsKey: 'abc', conversionTypes: [] },
        { action: 'set_tracking', wcsKey: WCS, conversionTypes: ['구매완료'] },
        { action: 'set_tracking', wcsKey: WCS, conversionTypes: ['sign_up', 'sign_up'] },
        { action: 'set_tracking', wcsKey: WCS, conversionTypes: ['purchase', 'sign_up', 'lead', 'schedule', 'add_to_cart', 'add_to_wishlist', 'view_content', 'subscribe', 'custom001', 'custom002', 'custom003'] },
        { action: 'set_tracking', wcsKey: WCS, conversionTypes: [], extra: 1 },
      ]) assert.equal((await patch(body)).status, 400, JSON.stringify(body));
      assert.equal((await row()).wcs_key, null);
    });
    await t.test('저장 → 계정 응답에 공통키·유형, 확인 전 상태 없음', async () => {
      const r = await patch({ action: 'set_tracking', wcsKey: WCS, conversionTypes: ['sign_up'] });
      assert.equal(r.status, 200);
      assert.deepEqual(r.body.data.tracking, { wcsKey: WCS, conversionTypes: ['sign_up'], check: null });
    });
    await t.test('설치 확인: 실운영 베스트라 HTML(12-06)은 설치됨', async () => {
      page(VESTRA_HTML);
      const r = await patch({ action: 'check_tracking' });
      assert.equal(r.status, 200);
      assert.equal(r.body.data.tracking.check.status, 'installed');
      assert.equal(r.body.data.tracking.check.url, 'https://vestra.ai.kr');
      assert.ok(r.body.data.tracking.check.foundKeys.includes(WCS));
    });
    await t.test('다른 키·태그 관리자만·미설치·사이트 오류를 구분한다', async () => {
      page(VESTRA_HTML.replaceAll(WCS, 's_999999999999'));
      assert.equal((await patch({ action: 'check_tracking' })).body.data.tracking.check.status, 'mismatch');
      page(VESTRA_HTML.replaceAll('wcs.naver.net/wcslog.js', 'example.invalid/x.js'));
      assert.equal((await patch({ action: 'check_tracking' })).body.data.tracking.check.status, 'via_gtm');
      page('<html><body>hello</body></html>');
      assert.equal((await patch({ action: 'check_tracking' })).body.data.tracking.check.status, 'missing');
      page('', 500);
      assert.equal((await patch({ action: 'check_tracking' })).body.data.tracking.check.status, 'unreachable');
    });
    await t.test('공통키를 바꾸면 이전 확인 결과를 지운다(옛 키 결과를 새 키의 설치됨으로 보이지 않게)', async () => {
      page(VESTRA_HTML);
      await patch({ action: 'check_tracking' });
      assert.equal((await row()).tracking_check.status, 'installed');
      const r = await patch({ action: 'set_tracking', wcsKey: 's_abcdef123456', conversionTypes: ['sign_up'] });
      assert.equal(r.body.data.tracking.check, null);
      assert.equal((await row()).tracking_check, null);
      // 같은 키로 유형만 바꾸면 결과는 유지
      await patch({ action: 'check_tracking' });
      await patch({ action: 'set_tracking', wcsKey: 's_abcdef123456', conversionTypes: ['lead'] });
      assert.equal((await row()).tracking_check.status, 'mismatch');
    });
    await t.test('저장 경합: 읽은 뒤 그사이 키가 바뀌었으면 409, 덮어쓰지 않는다(codex 4차 MED)', async () => {
      const { saveTrackingSettings } = require('../tracking/service.ts');
      const prismaModule = require('../../prisma.ts');
      const realUpdate = prismaModule.prisma.adAccount.updateMany.bind(prismaModule.prisma.adAccount);
      let once = true;
      prismaModule.prisma.adAccount.updateMany = async (args) => {
        if (once) { once = false; await db.exec(`UPDATE ad_accounts SET wcs_key = 's_zzzz99999999'`); }
        return realUpdate(args);
      };
      try {
        await assert.rejects(saveTrackingSettings('owner', id, { wcsKey: 's_abcdef123456', conversionTypes: [] }), (e) => e.status === 409);
        assert.equal((await row()).wcs_key, 's_zzzz99999999');
      } finally { prismaModule.prisma.adAccount.updateMany = realUpdate; }
      await db.exec(`UPDATE ad_accounts SET wcs_key = 's_abcdef123456'`);
    });
    await t.test('비즈채널을 바꾸면 이전 사이트로 본 확인 결과를 지운다(codex 4차 MED)', async () => {
      page(VESTRA_HTML.replaceAll(WCS, 's_abcdef123456'));
      await patch({ action: 'check_tracking' });
      assert.equal((await row()).tracking_check.status, 'installed');
      naver.state.channels.push({ ...SITE, nccBusinessChannelId: 'bsn-other-2', channelKey: 'https://other.example' });
      const r = await patch({ action: 'select_channel', channelId: 'bsn-other-2' });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal((await row()).tracking_check, null);
      await db.exec(`UPDATE ad_accounts SET business_channel_id = '${SITE.nccBusinessChannelId}'`);
    });
    await t.test('IDOR: 다른 소유자는 404, 저장·확인 모두 바뀌지 않는다', async () => {
      const before = await row();
      naver.state.calls.length = 0;
      assert.equal((await patch({ action: 'set_tracking', wcsKey: WCS, conversionTypes: [] }, 'other')).status, 404);
      assert.equal((await patch({ action: 'check_tracking' }, 'other')).status, 404);
      assert.deepEqual(await row(), before);
      assert.equal(naver.state.calls.length, 0, '남의 계정으로 네이버·사이트 호출 0');
      session.user = 'owner';
    });
    await t.test('매일 크론: 공통키 있는 활성 계정을 확인하고 결과를 남긴다', async () => {
      page(VESTRA_HTML.replaceAll(WCS, 's_abcdef123456'));
      const { checkAllTracking } = require('../tracking/service.ts');
      const r = await checkAllTracking();
      assert.deepEqual(r, { checked: 1, counts: { installed: 1 } });
    });
  } finally { await env.close(); }
});
