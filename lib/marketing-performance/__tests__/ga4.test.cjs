/* eslint-disable @typescript-eslint/no-require-imports */
/* global require */
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
let requests, reports;
const authPath = require.resolve('../../ga4/auth.ts');
require.cache[authPath] = { exports: {
  withGa4Request: work => work(),
  credentialCandidates: async () => [{ source:'service_account', version:'test', client: () => ({
    batchRunReports: async request => { requests = request.requests; return [{ reports }]; },
  }) }],
} };
const { ga4Totals, ga4Sources, ga4Daily } = require('../ga4-queries.ts');
const { performancePeriod } = require('../period.ts');
const period = performancePeriod(7, new Date('2026-12-28T00:00:00Z'));
let count = 0;
const scope = () => ({ ownerId:'test-'+(++count), domainId:'d', bindingId:'b', propertyId:'properties/1', host:'example.com', allowedSources:['service_account'], conversionEvents:[] });
const report = (headers, values, rowCount = values.length) => ({
  dimensionHeaders: headers.map(name => ({name})), rows: values.map(([dims,n]) => ({dimensionValues:dims.map(value=>({value})),metricValues:[{value:String(n)}]})),
  rowCount, metadata:{timeZone:'Asia/Seoul'}
});
test('합계는 날짜 범위 차원으로 구분하며 세션에 이벤트 필터를 걸지 않는다', async () => {
  reports = [
    report(['dateRange'], [[['date_range_1'],8],[['date_range_0'],10]]),
    report(['eventName','dateRange'], [[['sign_up','date_range_1'],1],[['form_start','date_range_0'],4],[['sign_up','date_range_0'],2]]),
    report(['date'], [[['20201001'],1]]), report(['date'], [[['20201002'],1]]),
  ];
  const result = await ga4Totals(scope(),period);
  assert.equal(result.state,'ok'); assert.equal(result.data.current.sessions,10); assert.equal(result.data.previous.sign_up,1);
  assert.equal(requests[0].dimensionFilter.filter.fieldName,'hostName');
  assert.equal(requests[0].dimensionFilter.andGroup,undefined);
  assert.equal(requests[0].metrics[0].name,'sessions'); assert.equal(requests[1].metrics[0].name,'eventCount');
});
test('보고서가 빠지면 실패하고 출처 잘림을 표시한다', async () => {
  reports = []; assert.equal((await ga4Totals(scope(),period)).state,'error');
  reports = [report(['sessionDefaultChannelGroup','sessionSourceMedium'], [[['Direct','x / y'],1]],2),
    report(['sessionDefaultChannelGroup','sessionSourceMedium'], []), report([], [[[],1]]), report([], [])];
  const result = await ga4Sources(scope(),period);
  assert.equal(result.state,'ok'); assert.equal(result.data.partial,true);
  assert.equal(requests[0].limit,1000);
});
test('일별 빈 행은 첫 측정 전에는 null, 이후에는 0', async () => {
  reports = [report(['date'], []), report(['date'], [[['20261223'],1]])];
  const result = await ga4Daily(scope(),period);
  assert.equal(result.state,'ok');
  assert.equal(result.data.find(r=>r.date==='2026-12-22').sessions,null);
  assert.equal(result.data.find(r=>r.date==='2026-12-23').sessions,0);
});
