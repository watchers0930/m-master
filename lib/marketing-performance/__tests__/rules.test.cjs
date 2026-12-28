/* eslint-disable @typescript-eslint/no-require-imports */
/* global require */
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { performancePeriod } = require('../period.ts');
const { activitySchema } = require('../../../schemas/marketing-performance.ts');
const { classifyChannel, aggregateSources } = require('../channels.ts');
const { signupSteps } = require('../signup-steps.ts');
const { verdict, signupComparison, costPerSignup } = require('../verdict.ts');
const p = { sessions: 10, form_start: 5, sign_up: 2 };
const block = (current, previous, current_complete = true, previous_complete = true) => ({ state: 'ok', data: { current, previous, current_complete, previous_complete, first_measured_on: '2020-01-01', sign_up_first_seen_on: null }, meta: { time_zone: 'Asia/Seoul', quality: {} } });
test('KST 날짜와 이전 기간의 길이', () => {
  for (const days of [7,30,90]) {
    const period = performancePeriod(days, new Date('2026-12-27T15:01:00Z'));
    assert.equal(period.current.to, '2026-12-27');
    assert.equal((Date.parse(period.current.to)-Date.parse(period.current.from))/86400000+1, days);
    assert.equal((Date.parse(period.current.from)-Date.parse(period.previous.to))/86400000, 1);
  }
});
test('출처 분류와 미배분 보존', () => {
  assert.equal(classifyChannel('Organic Search','NAVER / CPC'),'ads');
  assert.equal(classifyChannel('','blog.naver.com / referral'),'blog');
  assert.equal(classifyChannel('AI Assistants','x / referral'),'ai');
  assert.equal(classifyChannel('Organic Search','x / organic'),'search');
  assert.equal(classifyChannel('Direct','(direct) / (none)'),'direct');
  assert.equal(classifyChannel('(not set)','(not set)'),'other');
  const result = aggregateSources([['Direct','x / y',2]], [], { sessions: 4, sign_up: 0 }, false, '2026-12-01');
  assert.equal(result.rows.length, 7); assert.equal(result.unallocated.sessions, 2); assert.equal(result.partial, true); assert.equal(result.before_utm, true);
});
test('판정 우선순위, 비교, 비용, 가입 단계', () => {
  assert.equal(verdict(block(p,p,false,true),'2020-01-01','2026-01-01').code,'data_incomplete');
  assert.equal(verdict(block({...p,sign_up:0}, {...p,sessions:5}),'2020-01-01','2026-01-01').code,'zero_signup_more_sessions');
  assert.equal(verdict(block({...p,sign_up:0}, p),'2020-01-01','2026-01-01').code,'zero_signup');
  assert.equal(verdict(block(p,{...p,sign_up:1}),'2020-01-01','2026-01-01').code,'signup_up');
  assert.equal(verdict(block(p,{...p,sign_up:3}),'2020-01-01','2026-01-01').code,'signup_down');
  assert.equal(verdict(block(p,{...p,sessions:11}),'2020-01-01','2026-01-01').code,'signup_flat_sessions_down');
  assert.equal(verdict(block(p,p),'2020-01-01','2026-01-01').code,'signup_flat');
  assert.equal(signupComparison(block(p,{...p,sign_up:0}).data).change_rate,null);
  assert.deepEqual(signupSteps(block(p,p).data),{state:'ok',check_step:'sessions_to_form_start',drop:5});
  assert.equal(costPerSignup(block(p,p),{state:'no_data',reason:'not_connected'}).reason,'ads_no_data');
});
test('활동 본문의 날짜, URL, 필드를 검증', () => {
  const valid = { title: ' 활동 ', url: 'https://example.com', kind: 'blog', activity_date: '2020-01-01' };
  assert.equal(activitySchema.parse(valid).url,'https://example.com/');
  for (const patch of [{url:'javascript:alert(1)'},{url:'https://user:pass@example.com'}, {activity_date:'2024-02-30'}, {extra:1}, {title:'a\nb'}]) {
    assert.equal(activitySchema.safeParse({...valid,...patch}).success,false);
  }
});
test('활동 입력 오류는 한글로 전달한다', () => {
  const valid = { title: '활동', url: 'https://example.com', kind: 'blog', activity_date: '2020-01-01' };
  for (const patch of [{title:'  '}, {title: 1}, {title:'a'.repeat(201)}, {url:1}, {kind:'bad'}, {activity_date:1}, {extra:1}, {activity_date:'9999-01-01'}]) {
    const result = activitySchema.safeParse({...valid,...patch});
    assert.equal(result.success, false);
    assert.match(result.error.issues[0].message, /[가-힣]/);
  }
});
test('가입당 비용과 판정 주의 코드를 계산한다', () => {
  const ads = { state:'ok', data:{ cost_krw: 101, coverage:{complete:true} } };
  assert.deepEqual(costPerSignup(block(p,p), ads), {state:'ok',krw:51});
  assert.equal(costPerSignup(block({...p,sign_up:0},p),ads).reason,'zero_signup');
  assert.equal(costPerSignup(block(p,p,false),ads).reason,'ga4_incomplete');
  assert.equal(costPerSignup(block(p,p),{state:'ok',data:{coverage:{complete:false}}}).reason,'ads_incomplete');
  const thresholded = block(p,p); thresholded.meta.quality.thresholded = true;
  thresholded.data.first_measured_on = '2026-01-02';
  const result = verdict(thresholded,'2026-01-01','2026-02-01');
  assert.ok(result.cautions.includes('ga4_thresholded'));
  assert.ok(result.cautions.includes('ga4_measurement_started_in_window'));
});
