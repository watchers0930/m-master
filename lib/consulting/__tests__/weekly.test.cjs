/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require */
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { weeklyVerdict, weeklyEvidence } = require('../weekly-rules.ts');
const { weeklyActions, adEfficiency } = require('../weekly-actions.ts');
const { freshness } = require('../freshness.ts');
const { reportCost } = require('../cost.ts');
const { signupSteps } = require('../../marketing-performance/signup-steps.ts');
const { performancePeriod } = require('../../marketing-performance/period.ts');
const period = performancePeriod(30, new Date('2026-12-28T00:00:00Z'));
function fixture(current) { const data = { current, previous: current, current_complete:true, previous_complete:true, first_measured_on:'2020-01-01' }; return { period, ga4:{state:'ok',data}, steps:signupSteps(data), ads:{state:'no_data',reason:'not_connected'}, cost_per_signup:{state:'unavailable',reason:'ads_no_data'} }; }
test('weekly rules preserve ordering and action links', () => {
  const cases = [
    [fixture({sessions:0,form_start:0,sign_up:0}),'inflow'],
    [fixture({sessions:227,form_start:27,sign_up:5}),'sessions_to_form_start'],
    [fixture({sessions:10,form_start:8,sign_up:1}),'form_start_to_sign_up'],
    [fixture({sessions:10,form_start:3,sign_up:4}),'signup_exceeds_form_start'],
    [fixture({sessions:0,form_start:0,sign_up:1}),'not_sequential'],
  ];
  for (const [s, expected] of cases) { const v=weeklyVerdict(s); assert.equal(v.reason ?? v.code,expected); const ids=new Set(weeklyEvidence(s).map(e=>e.id)); const actions=weeklyActions(v,false); assert.equal(actions.length,3); for (const a of actions) assert.ok(a.evidenceIds.length && a.evidenceIds.every(id=>ids.has(id))); }
  const s=cases[1][0]; s.ga4.data.current_complete=false; assert.equal(weeklyVerdict(s).reason,'ga4_incomplete'); s.ga4={state:'error'}; assert.equal(weeklyVerdict(s).reason,'ga4_error'); s.ga4={state:'unmapped'}; assert.equal(weeklyVerdict(s).reason,'ga4_not_connected');
});
test('freshness boundaries and cost states', () => {
  const now='2026-12-28T00:00:00.000Z', f=at=>freshness('seo',at,now);
  assert.equal(f('2026-12-14T00:00:00.000Z').state,'fresh'); assert.equal(f('2026-12-13T23:59:59.999Z').state,'stale');
  assert.equal(f('2026-12-28T00:05:00.000Z').ageDays,0); assert.equal(f('2026-12-28T00:05:00.001Z').state,'future'); assert.equal(f(null).state,'never_collected');
  const oldGeo=freshness('geo','2026-11-01T00:00:00.000Z',now); assert.equal(oldGeo.state,'stale'); assert.equal(oldGeo.ageDays,57);
  for (const [row,state] of [[{ledgerId:'x',status:'uncertain',costKrw:32,reservedKrw:0},'booked_estimate'],[{ledgerId:'x',status:'failed',costKrw:0,reservedKrw:0},'settled'],[{ledgerId:null,status:'generating',costKrw:0,reservedKrw:1},'pending'],[{ledgerId:null,status:'failed',costKrw:0,reservedKrw:0},'not_charged'],[{ledgerId:null,status:'uncertain',costKrw:0,reservedKrw:1},'unconfirmed']]) assert.equal(reportCost(row).state,state);
});
test('all action descriptions explain the task and preserve their evidence', () => {
  const ids = new Set(weeklyEvidence(fixture({sessions:10,form_start:5,sign_up:2})).map(item=>item.id));
  for (const reason of ['ga4_not_connected','ga4_error','ga4_incomplete','not_sequential','signup_exceeds_form_start']) {
    const actions = weeklyActions({state:'held',reason}, false);
    assert.equal(actions.length, 3);
    for (const action of actions) {
      assert.ok(action.description.length > 10);
      assert.notEqual(action.description, `${action.title}을 확인하세요.`);
      assert.ok(action.evidenceIds.length && action.evidenceIds.every(id=>ids.has(id)));
    }
  }
  for (const code of ['inflow','sessions_to_form_start','form_start_to_sign_up']) {
    for (const adsOk of [false, true]) {
      for (const action of weeklyActions({state:'bottleneck',code}, adsOk)) {
        assert.ok(action.description.length > 10);
        assert.notEqual(action.description, `${action.title}을 확인하세요.`);
      }
    }
  }
  assert.equal(weeklyActions({state:'bottleneck',code:'inflow'}, true)[1].destination, 'ads');
});
test('weekly evidence distinguishes unavailable sources and incomplete periods', () => {
  const s = fixture({sessions:10,form_start:5,sign_up:2});
  const evidence = id => weeklyEvidence(s).find(item => item.id === id);
  for (const [ads,note] of [
    [{state:'no_data',reason:'not_connected'},'연결된 광고 계정 없음'],
    [{state:'no_data',reason:'never_served'},'광고 시작 전'],
    [{state:'error'},'광고 조회 실패'],
    [{state:'ok',data:{coverage:{complete:false},cost_krw:123}},'연결된 광고 계정 전체 합계 · 광고 성과 수집 불완전'],
    [{state:'ok',data:{coverage:{complete:true},cost_krw:123}},'연결된 광고 계정 전체 합계'],
  ]) {
    s.ads=ads; assert.equal(evidence('ads_cost').note,note);
    assert.equal(evidence('ads_cost').value,ads.state === 'ok' && ads.data.coverage.complete ? 123 : null);
    assert.ok(evidence('ads_cost_per_signup').note.startsWith(note));
  }
  s.ga4={state:'error'}; assert.equal(evidence('ga4_sign_up_previous').note,'GA4 조회 실패');
  s.ga4={state:'unmapped'}; assert.equal(evidence('ga4_sign_up_previous').note,'GA4 연결 필요');
  s.ga4=fixture({sessions:10,form_start:5,sign_up:2}).ga4;
  s.ga4.data.previous_complete=false; assert.equal(evidence('ga4_sign_up_previous').note,'직전 기간 집계 확인 불가');
  s.ga4.data.first_measured_on=null; assert.equal(evidence('ga4_sessions').value,null); assert.equal(evidence('ga4_sessions').note,'첫 측정일 확인 불가');
});
test('equal drops choose the first signup step', () => {
  assert.equal(weeklyVerdict(fixture({sessions:10,form_start:6,sign_up:2})).code,'sessions_to_form_start');
});

test('가입 단계 병목 + 광고 효율 근거 → 세 번째 할 일은 숫자가 든 광고 효율 점검, 근거가 없으면 기존 재확인', () => {
  const ad = { costKrw: 24904, costPerSignupKrw: 4981 };
  for (const code of ['sessions_to_form_start', 'form_start_to_sign_up']) {
    const a = weeklyActions({ state: 'bottleneck', code }, true, ad)[2];
    assert.equal(a.title, '광고 효율 점검');
    assert.equal(a.destination, 'ads');
    assert.deepEqual(a.evidenceIds, ['ads_cost', 'ads_cost_per_signup']);
    assert.match(a.description, /24,904원.*4,981원/);
    assert.notEqual(weeklyActions({ state: 'bottleneck', code }, true, null)[2].title, '광고 효율 점검');
  }
  assert.notEqual(weeklyActions({ state: 'bottleneck', code: 'inflow' }, true, ad)[2].title, '광고 효율 점검', '유입 부족은 광고 효율보다 유입이 먼저');
  assert.notEqual(weeklyActions({ state: 'held', reason: 'ga4_error' }, true, ad)[2].title, '광고 효율 점검', '판단 보류에는 붙이지 않는다');
});

test('광고 효율 근거는 광고 수집 완전 + 가입당 비용 계산 가능일 때만(조합 조건 고정)', () => {
  const ads = (complete) => ({ state: 'ok', data: { cost_krw: 24904, coverage: { complete } } });
  const ok = { state: 'ok', krw: 4981 }, no = { state: 'unavailable', reason: 'no_signups' };
  assert.deepEqual(adEfficiency({ ads: ads(true), cost_per_signup: ok }), { costKrw: 24904, costPerSignupKrw: 4981 });
  assert.equal(adEfficiency({ ads: ads(false), cost_per_signup: ok }), null, '광고 수집 미완전');
  assert.equal(adEfficiency({ ads: ads(true), cost_per_signup: no }), null, '가입당 비용 계산 불가');
  assert.equal(adEfficiency({ ads: { state: 'error' }, cost_per_signup: ok }), null, '광고 조회 실패');
});
