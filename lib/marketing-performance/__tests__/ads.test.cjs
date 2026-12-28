/* eslint-disable @typescript-eslint/no-require-imports */
/* global require */
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const db = {};
require.cache[require.resolve('../../prisma.ts')] = { exports: { prisma: db } };
require.cache[require.resolve('../../ads/access.ts')] = { exports: { isAdsOwner: id => id === 'owner' } };
const { adsSummary } = require('../ads.ts');
const period = { current: { from:'2026-12-01', to:'2026-12-03' } };
const day = s => new Date(s + 'T00:00:00Z');
test('행이 있는 날 + 마지막 완전 수집이 다시 읽은 7일만 확인된 날로 본다(새 테이블 없음)', async () => {
  // a: 12-02 시작, 12-02에만 행. statsSyncedAt 12-04 KST → 12-03·12-02…11-27 확인. 12-01은 시작 전이라 제외
  const accounts = [{id:'a',label:'A',status:'active',statsSyncedAt:new Date('2026-12-04T00:30:00+09:00')}, {id:'b',label:'B',status:'active',statsSyncedAt:new Date('2026-12-04T00:30:00+09:00')}]; // b: 완전 수집은 됐고 광고를 켠 적 없음
  db.adAccount = { findMany: async args => { assert.equal(args.where.ownerId,'owner'); return accounts; } };
  db.adPerformanceDaily = { groupBy: async args => {
    assert.equal(args.where.ownerId,'owner'); assert.equal(args.where.entityType,'campaign');
    return args._min ? [{adAccountId:'a',_min:{date:day('2026-12-02')},_max:{date:day('2026-12-02')}}] : [{adAccountId:'a',date:day('2026-12-02'),_sum:{impCnt:2,clkCnt:1,costKrw:50,ccnt:0}}];
  } };
  db.adOperationLog = { groupBy: async () => [] };
  assert.equal(db.adStatsCoverage, undefined, '광고 수집기용 새 테이블을 읽지 않는다');
  let result = await adsSummary('owner',period);
  assert.equal(result.data.coverage.complete,true); assert.equal(result.data.cost_krw,50); assert.equal(result.data.accounts.length,2);
  // 마지막 완전 수집이 12-03 KST면 12-03은 다시 읽히지 않았고 행도 없다 → 미확인
  accounts[0].statsSyncedAt = new Date('2026-12-03T06:00:00+09:00');
  result = await adsSummary('owner',period);
  assert.deepEqual(result.data.coverage.missing_days,['2026-12-03']);
  assert.equal(result.data.coverage.complete,false);
  // 완전 수집이 한 번도 없으면 행이 없는 날은 모두 미확인
  accounts[0].statsSyncedAt = null;
  result = await adsSummary('owner',period);
  assert.deepEqual(result.data.coverage.missing_days,['2026-12-03']);
  // 시작일을 모르는 활성 계정에 완전 수집 기록도 없으면 기간 전체가 미확인(수집 이력 없음 ≠ 광고 없음)
  accounts[0].statsSyncedAt = new Date('2026-12-04T00:30:00+09:00'); accounts[1].statsSyncedAt = null;
  result = await adsSummary('owner',period);
  assert.deepEqual(result.data.coverage.missing_days,['2026-12-01','2026-12-02','2026-12-03']);
  assert.deepEqual(await adsSummary('other',period),{state:'no_data',reason:'not_connected'});
});

test('연결을 해제한 계정: 마지막 성과 행 뒤만 제외하고, 그 전 미수집일은 누락으로 본다', async () => {
  const accounts = [{id:'a',label:'A',status:'active',statsSyncedAt:new Date('2026-12-04T00:30:00+09:00')}, {id:'x',label:'X',status:'disconnected',statsSyncedAt:new Date('2026-11-20T06:00:00+09:00')}];
  let xMax = '2026-12-01';
  db.adAccount = { findMany: async () => accounts };
  db.adPerformanceDaily = { groupBy: async args => args._min
    ? [{adAccountId:'a',_min:{date:day('2026-12-01')},_max:{date:day('2026-12-03')}},{adAccountId:'x',_min:{date:day('2026-11-01')},_max:{date:day(xMax)}}]
    : [{adAccountId:'a',date:day('2026-12-01'),_sum:{impCnt:1,clkCnt:0,costKrw:10,ccnt:0}},{adAccountId:'x',date:day('2026-12-01'),_sum:{impCnt:1,clkCnt:0,costKrw:5,ccnt:0}},
       ...(xMax === '2026-12-03' ? [{adAccountId:'x',date:day('2026-12-03'),_sum:{impCnt:1,clkCnt:0,costKrw:5,ccnt:0}}] : [])] };
  db.adOperationLog = { groupBy: async () => [] };
  let result = await adsSummary('owner',period);
  assert.equal(result.data.cost_krw,15);
  assert.equal(result.data.coverage.complete,true, '해제 뒤(12-02·12-03)는 수집이 멈춘 기간이라 누락이 아니다');
  xMax = '2026-12-03'; // 해제 전 12-03에 행이 있는데 12-02는 비어 있고 확인 기록도 없다
  result = await adsSummary('owner',period);
  assert.deepEqual(result.data.coverage.missing_days,['2026-12-02']);
  assert.equal(result.data.coverage.complete,false, '해제 계정의 미수집일도 비용 확정을 막는다(코덱스 HIGH)');
});
