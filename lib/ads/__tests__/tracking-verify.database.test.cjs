/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, process, __dirname */
// 전환 추적 검증(minteq 설계 §2.2·§4.4·§7 추적) — 실DB(PGlite) + 가짜 네이버·가짜 사이트.
// - 판정: ccnt 0 → unverified, 양수 → verified, 기준 이전 양수 → 미반영, 동기화 없음 → unknown, 기간(30일) 밖 → 미반영, 비활성 → unknown.
// - 격리: 같은 계정 id여도 다른 소유자(owner_id) 행은 섞이지 않는다. 계정 N개당 쿼리 1회.
// - 기준 시각 기록: 연결·키 교체·비즈채널 변경·공통키 변경 때 now, 같은 키 저장은 그대로, 기준 없는 계정의 첫 installed는 확인 시각(D2-보완).
// - 과거 installed JSON은 검증 없이 '검증됨'으로 승격하지 않는다(DTO·화면 판정).
require('../../visibility/__tests__/register.cjs');
require.cache[require.resolve('../../net/safe-fetch.ts')] = { exports: { safeFetch: (...a) => globalThis.fetch(...a) } };
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { setupAdsDb, request } = require('./fixtures/ads-db.cjs');
const { fakeNaver } = require('./fixtures/fake-naver.cjs');
const packageDir = process.env.PGLITE_SOCKET_PACKAGE;
const CID = '1234567';
const KEY = '0100000000aaaaaaaabbbbbbbbccccccccdddd1a2b', SECRET_KEY = 'AQAAAADsecretvalueSECRETVALUE9z8y==';
const KEY2 = '0100000000zzzzzzzzbbbbbbbbccccccccdddd9z9z';
const SITE = { nccBusinessChannelId: 'bsn-a001-00-000000015361946', channelTp: 'SITE', name: '베스트라', channelKey: 'https://vestra.ai.kr', pcInspectStatus: 'APPROVED', mobileInspectStatus: 'APPROVED', status: 'ELIGIBLE' };
const VESTRA_HTML = fs.readFileSync(path.join(__dirname, 'fixtures/vestra-home-20261206.html'), 'utf8');
const WCS = 's_125a653948c7';
const NOW = new Date('2026-12-16T01:00:00Z'); // KST 12-16 10:00
const BASIS = new Date('2026-12-10T03:00:00Z'); // KST 12-10 12:00

test('전환 추적 검증 on a real database', { skip: !packageDir && 'Set PGLITE_SOCKET_PACKAGE' }, async (t) => {
  const env = await setupAdsDb(packageDir);
  try {
    const { client, session } = env;
    const naver = fakeNaver();
    naver.state.keys.set(CID, { apiKey: KEY, secretKey: SECRET_KEY });
    naver.state.channels.push(SITE);
    env.useFetch(naver.fn);
    const { verificationFor, verificationForAccounts, TRACKING_VERIFY_WINDOW_DAYS } = require('../tracking/verify.ts');
    const list = require('../../../app/api/ads/accounts/route.ts');
    const one = require('../../../app/api/ads/accounts/[id]/route.ts');
    const call = async (fn) => { const res = await fn(); const text = await res.text(); assert.equal(text.includes(SECRET_KEY), false); return { status: res.status, body: JSON.parse(text) }; };
    const patch = (id, body, who = 'owner') => { session.user = who; return call(() => one.PATCH(request('PATCH', `/api/ads/accounts/${id}`, body), { params: Promise.resolve({ id }) })); };

    // 계정 A(owner, 실제 봉인 키로 연결) · 계정 B(other, 행만)
    const before = Date.now();
    const created = await call(() => list.POST(request('POST', '/api/ads/accounts', { customerId: CID, apiKey: KEY, secretKey: SECRET_KEY, label: '베스트라' })));
    assert.equal(created.status, 201);
    const A = created.body.data.account.id;
    const B = (await client.adAccount.create({ data: { ownerId: 'other', naverCustomerId: '7654321', label: '남', apiKeyEnc: 'x', secretKeyEnc: 'y', keyLast4: 'abcd', trackingBasisAt: BASIS, statsSyncedAt: NOW } })).id;
    const acc = (id) => client.adAccount.findUniqueOrThrow({ where: { id } });
    const perf = (accountId, ownerId, date, ccnt, naverId = 'cmp-1') => client.adPerformanceDaily.create({ data: {
      ownerId, adAccountId: accountId, entityType: 'campaign', naverId: `${naverId}-${date}`, date: new Date(`${date}T00:00:00Z`), impCnt: 10, clkCnt: 1, costKrw: 100, ccnt } });
    const verifyA = async () => (await verificationFor('owner', [await acc(A)], NOW)).get(A);

    await t.test('최초 연결은 기준 시각을 세운다(연결 시각)', async () => {
      const row = await acc(A);
      assert.ok(row.trackingBasisAt && row.trackingBasisAt.getTime() >= before - 1000, '연결 시 tracking_basis_at = now');
      assert.equal(row.statsSyncedAt, null);
    });

    await t.test('기준 없음 → unknown(전환이 있어도), 비활성 → unknown', async () => {
      await client.adAccount.update({ where: { id: A }, data: { trackingBasisAt: null, statsSyncedAt: NOW } });
      await perf(A, 'owner', '2026-12-12', 3);
      assert.equal((await verifyA()).state, 'unknown');
      await client.adAccount.update({ where: { id: A }, data: { trackingBasisAt: BASIS, status: 'invalid_key' } });
      const v = await verifyA();
      assert.equal(v.state, 'unknown');
      assert.equal(v.lastConversionDate, null);
      await client.adAccount.update({ where: { id: A }, data: { status: 'active' } });
      await client.adPerformanceDaily.deleteMany({});
    });

    await t.test('동기화 없음 → unknown, 기준 날짜를 수집한 동기화 + ccnt 0 → unverified', async () => {
      await client.adAccount.update({ where: { id: A }, data: { trackingBasisAt: BASIS, statsSyncedAt: null } });
      assert.equal((await verifyA()).state, 'unknown');
      // 같은 KST 날짜(기준 날짜 이후를 아직 수집 못 함) → unknown
      await client.adAccount.update({ where: { id: A }, data: { statsSyncedAt: new Date('2026-12-10T05:00:00Z') } });
      assert.equal((await verifyA()).state, 'unknown');
      // 다음 날 KST 06:00 동기화는 기준 날짜(당일 — 근거 아님)만 수집 → 아직 unknown
      await client.adAccount.update({ where: { id: A }, data: { statsSyncedAt: new Date('2026-12-10T21:00:00Z') } });
      assert.equal((await verifyA()).state, 'unknown', '기준 당일 집계만 본 동기화는 근거가 아니다(codex 12-16 MED)');
      // 이틀 뒤 KST 06:00 동기화(기준 다음 날 수집) + ccnt 0 행
      await client.adAccount.update({ where: { id: A }, data: { statsSyncedAt: new Date('2026-12-11T21:00:00Z') } });
      await perf(A, 'owner', '2026-12-12', 0);
      const v = await verifyA();
      assert.deepEqual({ ...v }, { state: 'unverified', windowDays: TRACKING_VERIFY_WINDOW_DAYS, basisAt: BASIS.toISOString(), lastConversionDate: null,
        statsSyncedAt: '2026-12-11T21:00:00.000Z', scope: 'account' });
      // 동기화가 기간(30일)보다 오래됐으면 unknown
      assert.equal((await verificationFor('owner', [await acc(A)], new Date('2027-01-20T00:00:00Z'))).get(A).state, 'unknown');
    });

    await t.test('기준 이전 양수는 미반영, 기준 이후 양수 → verified(최신 KST 날짜)', async () => {
      await perf(A, 'owner', '2026-12-09', 5); // 기준(12-10) 전날
      assert.equal((await verifyA()).state, 'unverified', '기준 이전 전환은 근거가 아니다');
      await perf(A, 'owner', '2026-12-10', 1); // 기준 날짜 당일 — 일별 합계라 설정 변경 전후를 가를 수 없어 미반영(codex 12-16 MED)
      assert.equal((await verifyA()).state, 'unverified', '기준 당일 전환은 근거가 아니다');
      await perf(A, 'owner', '2026-12-14', 2);
      const v = await verifyA();
      assert.equal(v.state, 'verified');
      assert.equal(v.lastConversionDate, '2026-12-14');
    });

    await t.test('30일 기간 밖 전환은 미반영', async () => {
      await client.adPerformanceDaily.deleteMany({});
      await client.adAccount.update({ where: { id: A }, data: { trackingBasisAt: new Date('2026-10-01T00:00:00Z'), statsSyncedAt: new Date('2026-12-15T21:00:00Z') } });
      await perf(A, 'owner', '2026-11-15', 4); // 12-16 기준 30일 전(11-16)보다 이전
      assert.equal((await verifyA()).state, 'unverified');
      await perf(A, 'owner', '2026-11-16', 1);
      assert.equal((await verifyA()).lastConversionDate, '2026-11-16');
      await client.adPerformanceDaily.deleteMany({});
      await client.adAccount.update({ where: { id: A }, data: { trackingBasisAt: BASIS, statsSyncedAt: new Date('2026-12-15T21:00:00Z') } });
    });

    await t.test('격리: 다른 소유자 행(같은 계정 id 포함)은 섞이지 않는다 + 계정 N개당 쿼리 1회', async () => {
      await perf(A, 'other', '2026-12-14', 9, 'deleg'); // 위임된 다른 소유자 행 — owner_id가 다르다
      await perf(B, 'other', '2026-12-13', 7);
      let n = 0;
      const db = { $queryRaw: (...a) => { n++; return client.$queryRaw(...a); } };
      const rows = await client.adAccount.findMany({ where: { id: { in: [A, B] } } });
      const m = await verificationForAccounts(rows, NOW, db);
      assert.equal(n, 1, '계정 2개(소유자 2명)에 쿼리 1회');
      assert.equal(m.get(A).state, 'unverified', '다른 소유자 행의 전환은 A의 근거가 아니다');
      assert.equal(m.get(B).state, 'verified');
      const mine = await verificationFor('owner', [rows.find((r) => r.id === B)], NOW);
      assert.equal(mine.get(B).state, 'unverified', 'owner 범위로 물으면 other의 B 전환은 보이지 않는다');
      n = 0;
      await verificationForAccounts([], NOW, db);
      assert.equal(n, 0, '계정이 없으면 쿼리 0');
      await client.adPerformanceDaily.deleteMany({});
    });

    await t.test('계정 API 응답(목록·상세)에 trackingVerification, 과거 installed는 승격하지 않는다', async () => {
      await client.adAccount.update({ where: { id: A }, data: { wcsKey: WCS, trackingCheck: { status: 'installed', checkedAt: new Date().toISOString(), url: 'https://vestra.ai.kr', foundKeys: [WCS] } } });
      session.user = 'owner';
      const l = await call(() => list.GET(request('GET', '/api/ads/accounts')));
      assert.equal(l.status, 200);
      const dto = l.body.data.find((x) => x.id === A);
      assert.equal(dto.trackingVerification.scope, 'account');
      assert.notEqual(dto.trackingVerification.state, 'verified');
      const { isTrackingTrusted } = require('../tracking/check.ts');
      assert.equal(isTrackingTrusted(dto.tracking.check, dto.trackingVerification), false, '설치됨 JSON만으로는 믿지 않는다');
      assert.equal(l.body.data.some((x) => x.id === B), false);
      const g = await call(() => one.GET(request('GET', `/api/ads/accounts/${A}`), { params: Promise.resolve({ id: A }) }));
      assert.equal(g.status, 200);
      assert.ok(g.body.data.account.trackingVerification);
    });

    await t.test('기준 갱신: 같은 공통키 저장은 그대로, 다른 공통키는 now, 비즈채널 변경·키 교체도 now', async () => {
      const set = (b) => client.adAccount.update({ where: { id: A }, data: { trackingBasisAt: b } });
      const old = new Date('2026-01-01T00:00:00Z');
      await set(old);
      assert.equal((await patch(A, { action: 'set_tracking', wcsKey: WCS, conversionTypes: ['lead'] })).status, 200);
      assert.equal((await acc(A)).trackingBasisAt.toISOString(), old.toISOString(), '키가 같으면 기준 유지');
      const t0 = Date.now();
      assert.equal((await patch(A, { action: 'set_tracking', wcsKey: 's_abcdef123456', conversionTypes: ['lead'] })).status, 200);
      assert.ok((await acc(A)).trackingBasisAt.getTime() >= t0 - 1000, '공통키 변경 → 기준 = now');

      await set(old);
      await client.adAccount.update({ where: { id: A }, data: { businessChannelId: SITE.nccBusinessChannelId } });
      naver.state.channels.push({ ...SITE, nccBusinessChannelId: 'bsn-other-2', channelKey: 'https://other.example' });
      assert.equal((await patch(A, { action: 'select_channel', channelId: SITE.nccBusinessChannelId })).status, 200);
      assert.equal((await acc(A)).trackingBasisAt.toISOString(), old.toISOString(), '같은 채널 재선택은 기준 유지');
      assert.equal((await patch(A, { action: 'select_channel', channelId: 'bsn-other-2' })).status, 200);
      assert.ok((await acc(A)).trackingBasisAt.getTime() >= t0 - 1000, '비즈채널 변경 → 기준 = now');
      await client.adAccount.update({ where: { id: A }, data: { businessChannelId: SITE.nccBusinessChannelId } });

      await set(old);
      naver.state.keys.set(CID, { apiKey: KEY2, secretKey: SECRET_KEY });
      const r = await patch(A, { action: 'replace_keys', apiKey: KEY2, secretKey: SECRET_KEY });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.ok((await acc(A)).trackingBasisAt.getTime() >= t0 - 1000, 'API 키 교체 → 기준 = now');
    });

    await t.test('D2-보완: 기준 없는 계정의 첫 installed가 기준을 세우고, 다음 확인은 덮지 않는다', async () => {
      naver.state.site.set('https://vestra.ai.kr/', { status: 200, body: VESTRA_HTML.replaceAll(WCS, 's_abcdef123456') });
      await client.adAccount.update({ where: { id: A }, data: { trackingBasisAt: null, trackingCheck: null } });
      // 설치되지 않은 확인은 기준을 세우지 않는다
      naver.state.site.set('https://vestra.ai.kr/', { status: 200, body: '<html><body>hello</body></html>' });
      assert.equal((await patch(A, { action: 'check_tracking' })).body.data.tracking.check.status, 'missing');
      assert.equal((await acc(A)).trackingBasisAt, null);
      naver.state.site.set('https://vestra.ai.kr/', { status: 200, body: VESTRA_HTML.replaceAll(WCS, 's_abcdef123456') });
      const r = await patch(A, { action: 'check_tracking' });
      assert.equal(r.body.data.tracking.check.status, 'installed');
      const basis = (await acc(A)).trackingBasisAt;
      assert.equal(basis?.toISOString(), r.body.data.tracking.check.checkedAt, '기준 = 첫 installed 확인 시각');
      assert.equal(r.body.data.trackingVerification.basisAt, basis.toISOString());
      await patch(A, { action: 'check_tracking' });
      assert.equal((await acc(A)).trackingBasisAt.toISOString(), basis.toISOString(), '기준이 있으면 덮지 않는다');
    });

    await t.test('IDOR: 다른 소유자는 404이고 기준이 바뀌지 않는다', async () => {
      const b = (await acc(A)).trackingBasisAt.toISOString();
      assert.equal((await patch(A, { action: 'set_tracking', wcsKey: 's_ffffff999999', conversionTypes: [] }, 'other')).status, 404);
      assert.equal((await acc(A)).trackingBasisAt.toISOString(), b);
      session.user = 'owner';
    });
  } finally { await env.close(); }
});
