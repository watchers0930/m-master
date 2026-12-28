/* eslint-disable @typescript-eslint/no-require-imports */
/* global require */
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test'), assert = require('node:assert/strict');
const counts = [0, 0, 0]; let failB = true; let failIndex = -1; let emptyTotalFixture = false;
require.cache[require.resolve('../auth.ts')] = { exports: {
  withGa4Request: work => work(),
  credentialCandidates: async () => [{ source: 'service_account', version: 'test', client: () => ({
    batchRunReports: async ({ requests }) => {
      if (emptyTotalFixture) return [{ reports: [{
        dimensionHeaders: [{ name: 'dateRange' }], rowCount: 1,
        rows: [{ dimensionValues: [{ value: 'date_range_0' }], metricValues: [{ value: '1' }] }],
        totals: [{ dimensionValues: [{ value: 'date_range_0' }], metricValues: [{ value: '1' }] }, {}],
      }] }];
      const first = requests[0].dimensions?.[0]?.name;
      const i = first === 'date' ? 1 : first === 'deviceCategory' ? 2 : 0;
      counts[i]++;
      if ((i === 1 && failB) || i === failIndex) throw { code: 429 };
      return [{ reports: requests.map(r => ({
        dimensionHeaders: (r.dimensions ?? []).map(d => ({ name: d.name })),
        metricHeaders: (r.metrics ?? []).map(m => ({ name: m.name })),
        rowCount: 0, rows: [], totals: [], metadata: { timeZone: 'Asia/Seoul' },
      })) }];
    },
  }) }],
} };
const { visitorData } = require('../visitor-data.ts');
const scope = { ok: true, scope: { ownerId: 'owner', domainId: 'domain', bindingId: 'binding', propertyId: 'properties/1', host: 'vestra.ai.kr', allowedSources: ['service_account'], conversionEvents: [] } };
test('batch errors are isolated and retries reuse the successful batches', async () => {
  const first = await visitorData('7d', scope, true);
  assert.equal(first.summary.state, 'ok');
  assert.equal(first.daily.state, 'error');
  assert.equal(first.inflow.state, 'ok');
  assert.equal(first.summary.data.comparison, 'unknown');
  failB = false;
  const second = await visitorData('7d', scope, true);
  assert.equal(second.daily.state, 'ok');
  assert.deepEqual(counts, [1, 2, 1]);
});
test('two-period response accepts an empty total for the period without data', async () => {
  emptyTotalFixture = true;
  const { runGa4Batch } = require('../batch.ts');
  const result = await runGa4Batch(scope.scope, 'empty-total-fixture', { startDate: '2026-12-27', endDate: '2026-12-28' }, [{ dateRanges: [{ startDate: '2026-12-28', endDate: '2026-12-28' }, { startDate: '2026-12-27', endDate: '2026-12-27' }], metrics: [{ name: 'sessions' }] }], reports => reports.length);
  emptyTotalFixture = false;
  assert.equal(result.status, 'success');
});
test('batch A and C failures do not affect other batches', async () => {
  for (const i of [0, 2]) {
    failIndex = i;
    const isolatedScope = { ok: true, scope: { ...scope.scope, bindingId: `failure-${i}` } };
    const result = await visitorData('7d', isolatedScope, true);
    assert.equal(result.summary.state, i === 0 ? 'error' : 'ok');
    assert.equal(result.daily.state, 'ok');
    assert.equal(result.devices.state, i === 2 ? 'error' : 'ok');
    assert.equal(result.inflow.state, i === 2 ? 'error' : 'ok');
  }
  failIndex = -1;
});

