/* eslint-disable @typescript-eslint/no-require-imports */
/* global require */
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test'), assert = require('node:assert/strict');
const { visitorPeriod } = require('../visitor-period.ts');
const { visitorRequests } = require('../visitor-requests.ts');
const { isReturn } = require('../visitor-rules.ts');
const { visitorsQuerySchema } = require('../../../schemas/ga4.ts');
const { summaryAndLandings, dailyAndPages, visitorDevices, visitorInflow } = require('../visitor-blocks.ts');
const { reportTruncated } = require('../batch.ts');
const report = (dimensions, rows, totals = [], rowCount = rows.length) => ({
  dimensionHeaders: dimensions.map(name => ({ name })), rowCount,
  rows: rows.map(([dims, values]) => ({ dimensionValues: dims.map(value => ({ value })), metricValues: values.map(value => ({ value: String(value) })) })),
  totals: totals.map(([dims, values]) => ({ dimensionValues: dims.map(value => ({ value })), metricValues: values.map(value => ({ value: String(value) })) })),
});
const provenance = { quality: {}, completeness: 'complete' };
test('two-period truncation counts dimension combinations rather than period rows', () => {
  const rows = Array.from({ length: 20 }, (_, i) => [0, 1].map(p => [[`/${i}`, `date_range_${p}`], [1]])).flat();
  assert.equal(reportTruncated(report(['landingPage', 'dateRange'], rows, [], 27)), true);
  assert.equal(reportTruncated(report(['landingPage', 'dateRange'], rows, [], 20)), false);
});
test('source and device row sums may exceed unique sessions without negative remainder', () => {
  const scope = visitorPeriod('today', false, new Date('2026-12-28T00:00:00Z'));
  const device = report(['deviceCategory'], [[['desktop'], [218]]], [[['RESERVED_TOTAL'], [217]]]);
  const browser = report(['browser'], [[['browser'], [218]]]);
  const sources = report(['sessionSource', 'sessionMedium'], [[['search', 'organic'], [218]]], [[['RESERVED_TOTAL', 'RESERVED_TOTAL'], [217]]]);
  const daily = report(['sessionSource', 'date'], []), landings = report(['sessionSource', 'landingPage'], []);
  const reports = [device, browser, sources, daily, landings];
  assert.equal(visitorDevices(reports).otherDevices, 0);
  const inflow = visitorInflow(reports, scope, provenance, '2026-12-28');
  assert.equal(inflow.otherSessions, 0);
  assert.equal(inflow.rows[0].sessions, 218);
  assert.equal(inflow.partial, false, '행 합이 GA4 전체(중복 없이 추정)보다 조금 큰 것은 정상 — 부분 집계 경고를 띄우지 않는다(운영 12-28: 행 합 140 > 139)');
});

test('복귀 세션은 복귀 전용 보고서로 센다 — 전체 출처 보고서 상위 500행 밖이어도 복귀+표시+기타=전체', () => {
  const scope = visitorPeriod('7d', false, new Date('2026-12-28T00:00:00Z'));
  const r = (dimensions, rows, totals = [], rowCount = rows.length) => report(dimensions, rows, totals, rowCount);
  const sources = r(['sessionSource', 'sessionMedium'], [[['(direct)', '(none)'], [60]], [['naver', 'cpc'], [20]]], [[['RESERVED_TOTAL', 'RESERVED_TOTAL'], [100]]], 600);
  const daily = r(['sessionSource', 'date'], [[['nid.naver.com', '20261227'], [10]], [['accounts.google.com', '20261226'], [4]]]);
  const landings = r(['sessionSource', 'landingPage'], [[['nid.naver.com', '/home'], [10]]]);
  const inflow = visitorInflow([null, null, sources, daily, landings], scope, { quality: {}, completeness: 'complete' }, '2026-12-01');
  assert.equal(inflow.loginReturn.sessions, 14, '복귀는 전체 출처 목록에 없어도 전용 보고서로 집계');
  assert.equal(inflow.baseSessions, 86);
  assert.equal(inflow.loginReturn.sessions + inflow.rows.reduce((n, x) => n + x.sessions, 0) + inflow.otherSessions, 100, '복귀 + 표시 + 기타 = 전체');
});

test('내부·테스트 화면 제외는 경로 경계까지 — /agents·/administer 는 정상 경로', () => {
  const { isInternalPath, internal } = require('../visitor-rules.ts');
  for (const p of ['/admin', '/admin/users', '/admin-login', '/agent', '/agent/listings/new']) assert.equal(isInternalPath(p), true, p);
  for (const p of ['/agents', '/agents-guide', '/administer', '/adminx', '/home']) assert.equal(isInternalPath(p), false, p);
  const filters = internal('pagePath').orGroup.expressions.map(e => [e.filter.stringFilter.matchType, e.filter.stringFilter.value]);
  assert.deepEqual(filters.filter(([t]) => t === 'BEGINS_WITH').map(([, v]) => v), ['/admin/', '/admin-login/', '/agent/'], 'GA4 필터도 경계(…/)로만 접두어 일치');
});

test('임계값·행 잘림·부분 집계면 전 기간 증감을 계산하지 않는다', () => {
  const scope = visitorPeriod('today', false, new Date('2026-12-28T00:00:00Z'));
  const rep = (dimensions, metrics, rows, totals = []) => ({ dimensionHeaders: dimensions.map(name => ({ name })), metricHeaders: metrics.map(name => ({ name })),
    rows: rows.map(([d, v]) => ({ dimensionValues: d.map(value => ({ value })), metricValues: v.map(value => ({ value: String(value) })) })),
    totals: totals.map(([d, v]) => ({ dimensionValues: d.map(value => ({ value })), metricValues: v.map(value => ({ value: String(value) })) })), rowCount: rows.length });
  const kpi = rep(['dateRange'], ['sessions','engagementRate','averageSessionDuration'], [[['date_range_1'],[10,0.5,20]],[['date_range_0'],[20,0.6,30]]]);
  const landing = rep(['landingPage'], ['sessions'], [[['/'],[20]]], [[['RESERVED_TOTAL'],[20]]]);
  for (const provenance of [{ quality: { thresholded: true }, completeness: 'complete' }, { quality: { truncatedRows: true }, completeness: 'complete' }, { quality: {}, completeness: 'partial' }])
    assert.equal(summaryAndLandings([kpi, landing], scope, false, '2026-12-01', provenance).summary.sessions.change, null, JSON.stringify(provenance));
});
test('a missing period total is zero only when that period has no nonzero rows', () => {
  const scope = visitorPeriod('today', false, new Date('2026-12-28T00:00:00Z'));
  const kpi = report(['dateRange'], [[['date_range_0'], [1, 0, 0]]]);
  const landing = report(['landingPage'], [[['/'], [1]]], [[['RESERVED_TOTAL'], [1]]]);
  const reach = report(['landingPage', 'sessionSource', 'sessionMedium', 'dateRange'], [[['/', 'a', 'b', 'date_range_0'], [1]]], [[['RESERVED_TOTAL', 'RESERVED_TOTAL', 'RESERVED_TOTAL', 'date_range_0'], [1]]]);
  const signup = report(['dateRange'], []);
  assert.equal(summaryAndLandings([kpi, landing, reach, signup], scope, true, null, provenance).summary.reach.reached.previous, 0);
  reach.rows.push({ dimensionValues: ['/', 'a', 'b', 'date_range_1'].map(value => ({ value })), metricValues: [{ value: '2' }] });
  assert.throws(() => summaryAndLandings([kpi, landing, reach, signup], scope, true, null, provenance));
});
test('title truncation does not change zero-filled daily data', () => {
  const scope = visitorPeriod('today', false, new Date('2026-12-28T00:00:00Z'));
  const first = report(['date'], [[['20261228'], [1]]]);
  const sessions = report(['date'], []), views = report(['date'], []);
  const pages = report(['pagePath'], []), titles = report(['pagePath', 'pageTitle'], [], [], 1001);
  const result = dailyAndPages([first, sessions, views, pages, titles], scope, provenance);
  assert.deepEqual(result.daily.points[0], { date: '2026-12-28', sessions: 0, views: 0 });
});
test('return landing truncation leaves complete daily zero fills intact', () => {
  const scope = visitorPeriod('today', false, new Date('2026-12-28T00:00:00Z'));
  const device = report(['deviceCategory'], [], []), browser = report(['browser'], []);
  const sources = report(['sessionSource', 'sessionMedium'], []);
  const daily = report(['sessionSource', 'date'], []), landings = report(['sessionSource', 'landingPage'], [], [], 501);
  const result = visitorInflow([device, browser, sources, daily, landings], scope, provenance, '2026-12-28');
  assert.equal(result.partial, true);
  assert.equal(result.loginReturn.bySource[0].daily[0].sessions, 0);
});
test('calendar boundaries and modal query filter', () => {
  const sunday = new Date('2023-12-31T03:00:00Z');
  assert.equal(visitorPeriod('this_week', false, sunday).current.from, '2023-12-25');
  assert.equal(visitorPeriod('this_month', false, sunday).days, 31);
  assert.deepEqual(visitorPeriod('today', false, new Date('2023-12-31T15:00:00Z')).previous, { from: '2023-12-31', to: '2023-12-31' });
  const { reach } = require('../visitor-rules.ts');
  const modal = reach.orGroup.expressions.find(e => e.andGroup).andGroup.expressions.find(e => e.filter.fieldName === 'pagePathPlusQueryString').filter.stringFilter.value;
  const re = new RegExp(modal);
  assert.equal(re.test('?auth=login&next=x'), true);
  assert.equal(re.test('?other=login'), false);
  assert.equal(re.test('?auth=login_extra'), false);
});
test('KST periods include today and use equally long previous ranges', () => {
  const now = new Date('2024-02-29T15:00:00Z');
  const s = visitorPeriod('30d', true, now);
  assert.deepEqual(s.current, { from: '2024-02-01', to: '2024-03-01' });
  assert.deepEqual(s.previous, { from: '2024-01-02', to: '2024-01-31' });
  assert.equal(visitorPeriod('this_week', true, now).days, 5);
  assert.equal(visitorPeriod('this_month', true, now).days, 1);
});
test('request counts and strict query options', () => {
  const s = visitorPeriod('7d', true, new Date('2026-12-28T00:00:00Z'));
  for (const [exclude, defined, expected] of [[true,true,15],[false,true,14],[true,false,13],[false,false,12]]) {
    const r = visitorRequests({ ...s, excludeInternal: exclude }, defined);
    assert.equal(r.a.length + r.b.length + r.c.length, expected);
    assert.ok([r.a, r.b, r.c].every(batch => batch.length <= 5));
  }
  assert.equal(visitorsQuerySchema.parse({ exclude_internal: 'false' }).exclude_internal, false);
  for (const exclude_internal of ['', '1']) assert.equal(visitorsQuerySchema.safeParse({ exclude_internal }).success, false);
  assert.equal(visitorsQuerySchema.safeParse({ other: 'x' }).success, false);
});
test('login returns match exact source and medium after normalization', () => {
  assert.equal(isReturn(' ACCOUNTS.GOOGLE.COM ', ' Referral '), true);
  assert.equal(isReturn('accounts.google.com.evil.com', 'referral'), false);
  assert.equal(isReturn('nid.naver.com', 'organic'), false);
});
test('period rows are identified by dateRange and first measurement controls changes', () => {
  const scope = visitorPeriod('today', false, new Date('2026-12-28T00:00:00Z'));
  const report = (dimensions, metrics, rows, totals = []) => ({
    dimensionHeaders: dimensions.map(name => ({ name })), metricHeaders: metrics.map(name => ({ name })),
    rows: rows.map(([dims, values]) => ({ dimensionValues: dims.map(value => ({ value })), metricValues: values.map(value => ({ value: String(value) })) })),
    totals: totals.map(([dims, values]) => ({ dimensionValues: dims.map(value => ({ value })), metricValues: values.map(value => ({ value: String(value) })) })), rowCount: rows.length,
  });
  const kpi = report(['dateRange'], ['sessions','engagementRate','averageSessionDuration'], [[['date_range_1'],[10,0.5,20]],[['date_range_0'],[20,0.6,30]]]);
  const landing = report(['landingPage'], ['sessions'], [[['/'],[20]]], [[['RESERVED_TOTAL'],[20]]]);
  const provenance = { quality: {}, completeness: 'complete' };
  const result = summaryAndLandings([kpi,landing], scope, false, '2026-12-27', provenance);
  assert.equal(result.summary.sessions.change, 1);
  assert.ok(Math.abs(result.summary.engagementRate.change - 0.1) < 1e-9);
  assert.equal(result.summary.reach.state, 'not_defined');
  assert.equal(summaryAndLandings([kpi,landing], scope, false, '2026-12-28', provenance).summary.sessions.change, null);
  const emptyDate = report(['date'], ['sessions'], []);
  const emptyViews = report(['date'], ['screenPageViews'], []);
  const emptyPages = report(['pagePath'], ['screenPageViews','sessions'], []);
  const emptyTitles = report(['pagePath','pageTitle'], ['screenPageViews'], []);
  const earliest = report(['date'], ['sessions'], [[['20261228'],[1]]]);
  assert.equal(dailyAndPages([earliest,emptyDate,emptyViews,emptyPages,emptyTitles], scope, provenance).daily.points[0].sessions, 0);
});

test('같은 경로는 한 줄로 합친다(기록 없음 중복 방지, 갭 G1·G5)', () => {
  const { mergeByPath } = require('../visitor-blocks.ts');
  const out = mergeByPath([
    { path: null, sessions: 25, reached: 1 }, { path: '/', sessions: 79, reached: 3 }, { path: null, sessions: 4, reached: 0 }, { path: '/', sessions: 2, reached: null },
  ]);
  assert.deepEqual(out, [{ path: '/', sessions: 81, reached: null }, { path: null, sessions: 29, reached: 1 }]);
});

test('첫 페이지 기타 = 전체 − 합친 뒤 표시한 행(합치기로 순위가 바뀌어도 표시 + 기타 = 전체)', () => {
  const scope = visitorPeriod('today', false, new Date('2026-12-28T00:00:00Z'));
  const rep = (dimensions, metrics, rows, totals = []) => ({ dimensionHeaders: dimensions.map(name => ({ name })), metricHeaders: metrics.map(name => ({ name })),
    rows: rows.map(([d, v]) => ({ dimensionValues: d.map(value => ({ value })), metricValues: v.map(value => ({ value: String(value) })) })),
    totals: totals.map(([d, v]) => ({ dimensionValues: d.map(value => ({ value })), metricValues: v.map(value => ({ value: String(value) })) })), rowCount: rows.length });
  const kpi = rep(['dateRange'], ['sessions','engagementRate','averageSessionDuration'], [[['date_range_0'],[130,0.6,30]]]);
  const landingRows = Array.from({ length: 21 }, (_, i) => [[`/p${i}`], [5]]);
  landingRows.push([['(not set)'], [3]], [[''], [3]]); // 합치면 '기록 없음' 6 → 순위가 오른다
  const landing = rep(['landingPage'], ['sessions'], landingRows, [[['RESERVED_TOTAL'], [130]]]);
  const { landings } = summaryAndLandings([kpi, landing], scope, false, '2026-12-01', { quality: {}, completeness: 'complete' });
  const shown = landings.rows.reduce((n, r) => n + r.sessions, 0);
  assert.equal(landings.rows.filter(r => r.path === null).length, 1);
  assert.equal(shown + landings.otherSessions, 130);
});
