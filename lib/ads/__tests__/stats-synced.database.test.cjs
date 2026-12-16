/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, process */
// 성과 동기화 시각(AdAccount.statsSyncedAt, minteq 설계 §2.1) — 실DB(PGlite) + 가짜 네이버.
// 캠페인 묶음을 빠짐없이 받은 실행만 기록한다: 캠페인 묶음 형식 오류·시간 예산 초과면 기록하지 않는다(전환 0을 '미검증'으로 단정할 근거가 없음).
// 키워드 묶음만 건너뛴 것은 기록한다(캠페인 행이 계정 합계). 이 시각이 있어야 verify.ts가 unverified를 낸다.
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setupApplyEnv } = require('./fixtures/apply-env.cjs');
const { json } = require('./fixtures/fake-naver.cjs');
const packageDir = process.env.PGLITE_SOCKET_PACKAGE;

test('성과 동기화 시각 on a real database', { skip: !packageDir && 'Set PGLITE_SOCKET_PACKAGE' }, async (t) => {
  const a = await setupApplyEnv(packageDir);
  const { client } = a.env;
  const S = a.naver.state;
  try {
    const { syncStats } = require('../sync-stats.ts');
    const { verificationFor } = require('../tracking/verify.ts');
    const p = await a.approved();
    assert.equal((await a.apply(p.id)).body.data.status, 'applied');
    const m = await a.mirrors(p.id);
    const campaignId = m.campaigns[0].naverId, keywordId = m.keywords[0].naverId;
    const now = new Date('2026-03-10T21:00:00Z'); // KST 03-11 06:00
    for (const d of ['2026-03-10', '2026-03-09', '2026-03-08', '2026-03-07', '2026-03-06', '2026-03-05', '2026-03-04'])
      S.dailyStats.set(d, new Map([...m.campaigns, ...m.groups, ...m.keywords].map((x) => [x.naverId, { impCnt: 10, clkCnt: 1, salesAmt: 100, ccnt: 0, avgRnk: 2 }])));
    const synced = async () => (await a.account()).statsSyncedAt;

    await t.test('캠페인 묶음 형식 오류면 기록하지 않는다', async () => {
      S.hooks.after = (c) => (c.path === '/stats' && c.query.ids.includes(campaignId) && JSON.parse(c.query.timeRange).since === '2026-03-08' ? json(200, { data: [{ id: campaignId, impCnt: 'x' }] }) : undefined);
      let r;
      try { r = await syncStats(7, now); } finally { a.resetFaults(); }
      assert.equal(r.accounts[0].outcome, 'ok');
      assert.equal(await synced(), null);
    });

    await t.test('시간 예산으로 캠페인 묶음이 빠지면 기록하지 않는다', async () => {
      let tick = 0;
      await syncStats(7, now, { clock: () => (tick += 1000), budgetMs: 0 });
      assert.equal(await synced(), null);
    });

    await t.test('키워드 묶음만 건너뛰었으면 기록한다 → 기준 이후면 ccnt 0 = unverified', async () => {
      S.hooks.after = (c) => (c.path === '/stats' && c.query.ids.includes(keywordId) ? json(200, { not: 'stats' }) : undefined);
      let r;
      try { r = await syncStats(7, now); } finally { a.resetFaults(); }
      assert.ok(r.accounts[0].skippedBatches > 0);
      assert.equal((await synced())?.toISOString(), now.toISOString());
      await client.adAccount.update({ where: { id: a.accountId }, data: { trackingBasisAt: new Date('2026-03-05T00:00:00Z') } });
      const v = (await verificationFor('owner', [await a.account()], new Date('2026-03-11T01:00:00Z'))).get(a.accountId);
      assert.equal(v.state, 'unverified');
    });

    await t.test('키 무효 계정은 기록하지 않는다(호출 0)', async () => {
      await client.adAccount.update({ where: { id: a.accountId }, data: { status: 'invalid_key', statsSyncedAt: null } });
      await syncStats(7, now);
      assert.equal(await synced(), null);
      await client.adAccount.update({ where: { id: a.accountId }, data: { status: 'active' } });
    });
  } finally {
    delete process.env.ADS_EXECUTION_ENABLED;
    await a.env.close();
  }
});
