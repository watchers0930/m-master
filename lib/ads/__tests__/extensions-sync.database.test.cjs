/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, process */
// 확장소재 검수 동기화(minteq 설계 §2.2 '확장소재 동기화'·§3.7·§7) — 실DB(PGlite) + 가짜 네이버.
// - 크론: 검수 중 확장소재 그룹마다 목록 1회 → APPROVED 반영(inspect_status·last_synced_at만, user_lock 불변), 응답에 없는 ID 보존,
//   형식 오류·5xx·시간초과는 그 그룹만 건너뜀(값 보존), 401 → invalid_key 후 계정 중단, 계정당 30그룹·오래된 것부터 순환, 마감 후 deferred.
// - 조건부 writer: 목록 조회(list.ts)와 크론이 겹칠 때 먼저 읽은(오래된) 결과는 나중에 써도 skip. DENIED 알림은 1회.
// 가짜 훅은 기록·장애 주입·경합 재현만 한다 — 단언은 훅 밖에서.
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setupProposalsEnv } = require('./fixtures/proposals-env.cjs');
const { json } = require('./fixtures/fake-naver.cjs');
const packageDir = process.env.PGLITE_SOCKET_PACKAGE;

const T = (m) => new Date(Date.UTC(2026, 11, 16, 3, m)); // 2026-12-16 12:mm KST

test('확장소재 검수 동기화 on a real database', { skip: !packageDir && 'Set PGLITE_SOCKET_PACKAGE' }, async (t) => {
  const p = await setupProposalsEnv(packageDir);
  const { client } = p.env;
  const S = p.naver.state;
  try {
    const { syncExtensionInspect, applyExtensionSnapshot, MAX_GROUPS_PER_ACCOUNT } = require('../extensions/sync.ts');
    const { syncInspect } = require('../sync-inspect.ts');
    const { groupExtensions } = require('../extensions/list.ts');
    const account = () => client.adAccount.findUniqueOrThrow({ where: { id: p.accountId } });
    const ext = (groupId, type, naverId, data = {}) => client.adExtension.create({ data: {
      ownerId: 'owner', adAccountId: p.accountId, parentNaverId: groupId, type, status: 'created', naverId, content: {}, inspectStatus: 'UNDER_REVIEW', ...data } });
    const naverExt = (groupId, type, id, inspectStatus, extra = {}) => S.extensions.push({ nccAdExtensionId: id, ownerId: groupId, type, userLock: false, inspectStatus, status: 'ELIGIBLE', delFlag: false, adExtension: {}, ...extra });
    const row = (naverId) => client.adExtension.findFirstOrThrow({ where: { naverId } });
    const extGets = (from) => S.calls.slice(from).filter((c) => c.method === 'GET' && c.path === '/ncc/ad-extensions');
    const run = async (deps = {}, deadline = Date.now() + 60_000) => syncExtensionInspect([await account()], deadline, deps);
    const reset = async () => { S.hooks = {}; S.extensions.length = 0; await client.adExtension.deleteMany({}); await client.adAlert.deleteMany({}); };

    await t.test('APPROVED 반영 — inspect_status·last_synced_at만, user_lock 불변, 누락 ID 보존, 그룹당 목록 1회', async () => {
      await ext('grp-1', 'HEADLINE', 'ext-1', { userLock: true });
      await ext('grp-1', 'DESCRIPTION', 'ext-2');
      await ext('grp-1', 'SUB_LINKS', 'ext-gone', { inspectStatus: 'PENDING' }); // 네이버 응답에 없음
      naverExt('grp-1', 'HEADLINE', 'ext-1', 'APPROVED');
      naverExt('grp-1', 'DESCRIPTION', 'ext-2', 'UNDER_REVIEW');
      const n0 = S.calls.length;
      const s = await run({ now: () => T(0) });
      assert.deepEqual(extGets(n0).map((c) => c.query.ownerId), ['grp-1'], '그룹당 목록 1회');
      assert.deepEqual({ accounts: s.accounts, groups: s.groups, updated: s.updated, missing: s.missing, errors: s.errors, deferred: s.deferred },
        { accounts: 1, groups: 1, updated: 2, missing: 1, errors: 0, deferred: 0 });
      const r1 = await row('ext-1');
      assert.equal(r1.inspectStatus, 'APPROVED');
      assert.equal(r1.userLock, true, '크론은 user_lock을 쓰지 않는다');
      assert.equal(r1.lastSyncedAt.toISOString(), T(0).toISOString());
      const gone = await row('ext-gone');
      assert.deepEqual([gone.inspectStatus, gone.lastSyncedAt], ['PENDING', null], '응답에 없는 ID는 값 보존');
    });

    await t.test('형식 오류·5xx·시간초과는 그 그룹만 건너뛰고 값 보존, 다른 그룹은 반영', async () => {
      await reset();
      for (const g of ['grp-a', 'grp-b', 'grp-c', 'grp-d']) { await ext(g, 'HEADLINE', `ext-${g}`); naverExt(g, 'HEADLINE', `ext-${g}`, 'APPROVED'); }
      S.hooks.before = (c) => {
        if (c.path !== '/ncc/ad-extensions') return undefined;
        if (c.query.ownerId === 'grp-a') return json(200, { not: 'a list' });
        if (c.query.ownerId === 'grp-b') return json(503, { code: 9999, title: 'down' });
        if (c.query.ownerId === 'grp-c') throw new Error('socket timeout');
        return undefined;
      };
      let s;
      try { s = await run({ now: () => T(1) }); } finally { S.hooks = {}; }
      assert.equal(s.errors, 3);
      assert.equal(s.updated, 1);
      for (const g of ['grp-a', 'grp-b', 'grp-c']) {
        const r = await row(`ext-${g}`);
        assert.deepEqual([r.inspectStatus, r.lastSyncedAt], ['UNDER_REVIEW', null], `${g} 값 보존`);
      }
      assert.equal((await row('ext-grp-d')).inspectStatus, 'APPROVED');
      assert.equal((await account()).status, 'active', '일시 오류는 계정 상태를 바꾸지 않는다');
    });

    await t.test('401 → invalid_key(markInvalidKey) 후 계정 처리 중단, 값 보존', async () => {
      await reset();
      for (const g of ['grp-x', 'grp-y', 'grp-z']) { await ext(g, 'HEADLINE', `ext-${g}`); naverExt(g, 'HEADLINE', `ext-${g}`, 'APPROVED'); }
      S.hooks.before = (c) => (c.path === '/ncc/ad-extensions' ? json(401, { code: 1001, title: 'Unauthorized' }) : undefined);
      const n0 = S.calls.length;
      let s;
      try { s = await run({ now: () => T(2) }); } finally { S.hooks = {}; }
      assert.equal((await account()).status, 'invalid_key');
      assert.ok(extGets(n0).length <= 2, '인증 실패 뒤 새 그룹을 시작하지 않는다(동시성 2 이내)');
      assert.equal(s.errors, 1);
      assert.equal(await client.adExtension.count({ where: { inspectStatus: 'APPROVED' } }), 0);
      assert.equal(await client.adAlert.count({ where: { type: 'ads.key_invalid' } }), 1);
      // 키 무효 계정은 다음 실행에서 대상이 아니다(DB 상태로 거름) — 호출 0
      const n1 = S.calls.length;
      const s2 = await run({ now: () => T(3) });
      assert.equal(S.calls.length, n1);
      assert.equal(s2.groups, 0);
      await client.adAccount.update({ where: { id: p.accountId }, data: { status: 'active' } });
    });

    await t.test('조건부 writer: 오래된 결과는 최신 값을 덮지 않는다(목록 조회와 크론이 겹칠 때)', async () => {
      await reset();
      await ext('grp-r', 'HEADLINE', 'ext-r');
      naverExt('grp-r', 'HEADLINE', 'ext-r', 'UNDER_REVIEW');
      const g = await client.adGroup.create({ data: { ownerId: 'owner', adAccountId: p.accountId, naverId: 'grp-r', name: '그룹 R', parentNaverId: 'cmp-r' } });
      // 크론이 T(10)에 UNDER_REVIEW를 읽은 직후, 화면 목록 조회가 T(11)에 APPROVED를 읽어 먼저 쓴다 → 크론의 늦은 쓰기는 skip
      let inner = false;
      S.hooks.before = async (c) => {
        if (inner || c.path !== '/ncc/ad-extensions') return undefined;
        const stale = json(200, S.extensions.filter((e) => e.ownerId === 'grp-r').map((e) => ({ ...e })));
        S.extensions.find((e) => e.nccAdExtensionId === 'ext-r').inspectStatus = 'APPROVED';
        inner = true;
        try { await groupExtensions('owner', g.id, { now: () => T(11) }); } finally { inner = false; }
        return stale;
      };
      let s;
      try { s = await run({ now: () => T(10) }); } finally { S.hooks = {}; }
      assert.equal(s.skippedStale, 1);
      assert.equal(s.updated, 0);
      const r = await row('ext-r');
      assert.equal(r.inspectStatus, 'APPROVED', '최신 값 유지');
      assert.equal(r.lastSyncedAt.toISOString(), T(11).toISOString());
      // 직접: 같은 시각·더 이른 시각은 skip, 더 늦은 시각은 반영. 목록 조회 경로는 user_lock도 쓴다
      assert.deepEqual(await applyExtensionSnapshot(p.accountId, [{ naverId: 'ext-r', inspectStatus: 'PENDING' }], T(11), { writeUserLock: false }), { updated: 0, skippedStale: 1, denied: [] });
      assert.deepEqual(await applyExtensionSnapshot(p.accountId, [{ naverId: 'ext-r', inspectStatus: 'ELIGIBLE', userLock: true }], T(12), { writeUserLock: true }), { updated: 1, skippedStale: 0, denied: [] });
      assert.deepEqual([(await row('ext-r')).inspectStatus, (await row('ext-r')).userLock], ['ELIGIBLE', true]);
      // 다른 계정 범위·creating 행은 쓰지 않는다
      await client.adExtension.update({ where: { id: r.id }, data: { status: 'creating' } });
      assert.deepEqual(await applyExtensionSnapshot(p.accountId, [{ naverId: 'ext-r', inspectStatus: 'DENIED' }], T(20), { writeUserLock: false }), { updated: 0, skippedStale: 0, denied: [] });
      assert.deepEqual(await applyExtensionSnapshot('other-account', [{ naverId: 'ext-r', inspectStatus: 'DENIED' }], T(20), { writeUserLock: false }), { updated: 0, skippedStale: 0, denied: [] });
      await client.adGroup.delete({ where: { id: g.id } });
    });

    await t.test('새 DENIED 알림은 1회(크론 재실행·목록 조회가 다시 봐도 늘지 않음)', async () => {
      await reset();
      await ext('grp-d1', 'HEADLINE', 'ext-d1');
      naverExt('grp-d1', 'HEADLINE', 'ext-d1', 'DENIED');
      await run({ now: () => T(30) });
      const alerts = () => client.adAlert.findMany({ where: { type: 'ads.inspect_denied' } });
      let al = await alerts();
      assert.equal(al.length, 1);
      assert.deepEqual([al[0].dedupeKey, al[0].payload.entity, al[0].payload.naverId], ['ext-d1', 'extension', 'ext-d1']);
      await run({ now: () => T(31) });
      const s = await applyExtensionSnapshot(p.accountId, [{ naverId: 'ext-d1', inspectStatus: 'DENIED' }], T(40), { writeUserLock: true });
      assert.deepEqual(s.denied, [], '이미 DENIED였으면 새 반려가 아니다');
      al = await alerts();
      assert.equal(al.length, 1);
    });

    await t.test('계정당 30그룹 상한·동기화가 오래된(NULL) 그룹부터 순환, 마감 후 deferred', async () => {
      await reset();
      const groups = Array.from({ length: MAX_GROUPS_PER_ACCOUNT + 2 }, (_, i) => `grp-${String(i).padStart(2, '0')}`);
      for (const g of groups) { await ext(g, 'HEADLINE', `ext-${g}`); naverExt(g, 'HEADLINE', `ext-${g}`, 'UNDER_REVIEW'); }
      let n0 = S.calls.length;
      await run({ now: () => T(50) });
      const first = extGets(n0).map((c) => c.query.ownerId);
      assert.equal(first.length, MAX_GROUPS_PER_ACCOUNT);
      assert.equal(new Set(first).size, MAX_GROUPS_PER_ACCOUNT, '같은 그룹은 주기당 1회');
      const left = groups.filter((g) => !first.includes(g));
      assert.equal(left.length, 2);
      n0 = S.calls.length;
      await run({ now: () => T(51) });
      const second = extGets(n0).map((c) => c.query.ownerId);
      assert.deepEqual(second.slice(0, 2).sort(), left.sort(), '지난번에 못 본 그룹(NULL)부터');
      // 마감이 지났으면 네이버를 부르지 않고 미룬다
      n0 = S.calls.length;
      const s = await run({ now: () => T(52) }, Date.now() - 1);
      assert.equal(extGets(n0).length, 0);
      assert.equal(s.deferred, MAX_GROUPS_PER_ACCOUNT);
    });

    await t.test('크론(syncInspect) 응답에 extensions 요약, 시간 예산이 0이면 키워드·소재도 건너뜀', async () => {
      await reset();
      await ext('grp-k', 'HEADLINE', 'ext-k');
      naverExt('grp-k', 'HEADLINE', 'ext-k', 'APPROVED');
      const r = await syncInspect(T(60));
      assert.deepEqual(Object.keys(r.extensions).sort(), ['accounts', 'deferred', 'errors', 'groups', 'missing', 'skippedStale', 'updated']);
      assert.equal(r.extensions.updated, 1);
      assert.equal((await row('ext-k')).inspectStatus, 'APPROVED');
      await client.adExtension.update({ where: { id: (await row('ext-k')).id }, data: { inspectStatus: 'UNDER_REVIEW' } });
      const n0 = S.calls.length;
      let clock = 0;
      const late = await syncInspect(T(61), { clock: () => (clock += 1000), budgetMs: 0 });
      assert.equal(extGets(n0).length, 0, '예산 0 → 확장소재 호출 0');
      assert.equal(late.extensions.deferred, 1);
    });
  } finally {
    await p.env.close();
  }
});
