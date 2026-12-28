import type { protos } from '@google-analytics/data';
import { withGa4Request } from '@/lib/ga4/auth';
import { runGa4 } from '@/lib/ga4/run';
import { Ga4Failure } from '@/lib/ga4/errors';
import { toGa4Block } from '@/lib/ga4/block';
import type { Ga4Scope, Ga4Result } from '@/types/ga4';
import type { Ga4Totals, PeriodTotals, PerformancePeriod, SourcesData, DailySessions } from '@/types/marketing-performance';
import { aggregateSources } from './channels';
import { dates } from './period';

type Request = protos.google.analytics.data.v1beta.IRunReportRequest;
type Report = protos.google.analytics.data.v1beta.IRunReportResponse;
const metric = (name: string) => [{ name }];
const dimensions = (...names: string[]) => names.map(name => ({ name }));
const eventFilter = (values: string[]) => ({ filter: { fieldName: 'eventName', inListFilter: { values } } });
const range = (from: string, to: string) => ({ startDate: from, endDate: to });
const earliest = (event?: string): Request => ({
  dateRanges: [range('2020-10-01', 'today')], dimensions: dimensions('date'), metrics: metric(event ? 'eventCount' : 'sessions'),
  ...(event ? { dimensionFilter: eventFilter([event]) } : {}),
  orderBys: [{ dimension: { dimensionName: 'date' } }], limit: 1,
});
function rows(report: Report): { dims: Record<string,string>; value: number }[] {
  return (report.rows ?? []).map(row => ({
    dims: Object.fromEntries((report.dimensionHeaders ?? []).map((h, i) => [h.name ?? '', row.dimensionValues?.[i]?.value ?? ''])),
    value: Number(row.metricValues?.[0]?.value ?? 0),
  }));
}
function firstDate(report: Report): string | null {
  const d = rows(report)[0]?.dims.date;
  return d && /^\d{8}$/.test(d) ? d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6,8) : null;
}
async function batch<T>(scope: Ga4Scope, key: string, period: PerformancePeriod, requests: Request[], parse: (reports: Report[]) => T): Promise<Ga4Result<T>> {
  return withGa4Request(() => runGa4(scope, key, range(period.current.from, period.current.to), async (client, property) => {
    const [response] = await client.batchRunReports({ property, requests });
    const reports = response.reports ?? [];
    if (reports.length !== requests.length || reports.some(r => !r)) throw new Ga4Failure('upstream_error');
    for (const report of reports) {
      for (const row of report.rows ?? []) {
        const value = row.metricValues?.[0]?.value;
        if (value == null || value === '' || !Number.isFinite(Number(value))) throw new Ga4Failure('upstream_error');
        if ((row.dimensionValues?.length ?? 0) !== (report.dimensionHeaders?.length ?? 0)) throw new Ga4Failure('upstream_error');
      }
    }
    return parse(reports);
  }));
}
function complete<T>(result: Extract<Ga4Result<T>, { status: 'success' }>, first: string | null, from: string): boolean {
  const p = result.provenance;
  return !!first && from >= first && p.completeness === 'complete' && !p.quality.sampled && !p.quality.dataLossFromOtherRow;
}
export async function ga4Totals(scope: Ga4Scope, period: PerformancePeriod) {
  const ranges = [range(period.current.from, period.current.to), range(period.previous.from, period.previous.to)];
  const result = await batch(scope, 'mp-totals-v1', period, [
    { dateRanges: ranges, metrics: metric('sessions') },
    { dateRanges: ranges, metrics: metric('eventCount'), dimensions: dimensions('eventName'), dimensionFilter: eventFilter(['form_start','sign_up']) },
    earliest(), earliest('sign_up'),
  ], reports => {
    const totals = (): PeriodTotals => ({ sessions: 0, form_start: 0, sign_up: 0 });
    const current = totals(), previous = totals();
    for (const row of rows(reports[0])) {
      const target = row.dims.dateRange === 'date_range_1' ? previous : current;
      target.sessions += row.value;
    }
    for (const row of rows(reports[1])) {
      const target = row.dims.dateRange === 'date_range_1' ? previous : current;
      if (row.dims.eventName === 'form_start' || row.dims.eventName === 'sign_up') target[row.dims.eventName] += row.value;
    }
    return { current, previous, first_measured_on: firstDate(reports[2]), sign_up_first_seen_on: firstDate(reports[3]) };
  });
  if (result.status !== 'success') return toGa4Block<Ga4Totals>(result);
  const data: Ga4Totals = { ...result.data, current_complete: complete(result, result.data.first_measured_on, period.current.from), previous_complete: complete(result, result.data.first_measured_on, period.previous.from) };
  return toGa4Block({ ...result, data });
}
export async function ga4Sources(scope: Ga4Scope, period: PerformancePeriod) {
  const datesRange = [range(period.current.from, period.current.to)];
  const dims = dimensions('sessionDefaultChannelGroup', 'sessionSourceMedium');
  const result = await batch(scope, 'mp-sources-v1', period, [
    { dateRanges: datesRange, metrics: metric('sessions'), dimensions: dims, limit: 1000 },
    { dateRanges: datesRange, metrics: metric('eventCount'), dimensions: dims, dimensionFilter: eventFilter(['sign_up']), limit: 1000 },
    { dateRanges: datesRange, metrics: metric('sessions') },
    { dateRanges: datesRange, metrics: metric('eventCount'), dimensionFilter: eventFilter(['sign_up']) },
  ], reports => ({
    sessions: rows(reports[0]).map(r => [r.dims.sessionDefaultChannelGroup, r.dims.sessionSourceMedium, r.value] as [string,string,number]),
    signups: rows(reports[1]).map(r => [r.dims.sessionDefaultChannelGroup, r.dims.sessionSourceMedium, r.value] as [string,string,number]),
    totals: { sessions: rows(reports[2])[0]?.value ?? 0, sign_up: rows(reports[3])[0]?.value ?? 0 },
    truncated: reports.slice(0,2).some(r => Number(r.rowCount ?? 0) > (r.rows?.length ?? 0)),
  }));
  if (result.status !== 'success') return toGa4Block(result);
  const q = result.provenance.quality;
  const data: SourcesData = aggregateSources(result.data.sessions, result.data.signups, result.data.totals,
    result.data.truncated || result.provenance.completeness === 'partial' || !!q.sampled || !!q.dataLossFromOtherRow || !!q.thresholded, period.current.from);
  return toGa4Block({ ...result, data });
}
export async function ga4Daily(scope: Ga4Scope, period: PerformancePeriod) {
  const result = await batch(scope, 'mp-daily-v1', period, [
    { dateRanges: [range(period.current.from, period.current.to)], dimensions: dimensions('date'), metrics: metric('sessions'), limit: 100 },
    earliest(),
  ], reports => ({ entries: rows(reports[0]), first: firstDate(reports[1]) }));
  if (result.status !== 'success') return toGa4Block(result);
  const values = new Map(result.data.entries.map(r => {
    const d = r.dims.date; return [d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6,8), r.value];
  }));
  const quality = result.provenance.quality;
  const canFill = result.provenance.completeness === 'complete' && !quality.sampled && !quality.dataLossFromOtherRow && !quality.thresholded;
  const data: DailySessions[] = dates(period.current.from, period.current.to).map(date => ({
    date, sessions: values.get(date) ?? (canFill && result.data.first && date >= result.data.first ? 0 : null),
  }));
  return toGa4Block({ ...result, data });
}
