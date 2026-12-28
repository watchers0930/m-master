import type { protos } from '@google-analytics/data';
import type { Ga4Scope } from '@/types/ga4';
import { runGa4 } from './run';
import { Ga4Failure } from './errors';
export type Request = protos.google.analytics.data.v1beta.IRunReportRequest;
export type Report = protos.google.analytics.data.v1beta.IRunReportResponse;
export type ParsedRow = { dims: Record<string, string>; metrics: number[] };
function parseRows(report: Report, rows: NonNullable<Report['rows']>): ParsedRow[] {
  return rows.map(row => ({ dims: Object.fromEntries((report.dimensionHeaders ?? []).map((h, i) => [h.name ?? '', row.dimensionValues?.[i]?.value ?? ''])), metrics: (row.metricValues ?? []).map(v => Number(v.value)) }));
}
export const reportRows = (report: Report) => parseRows(report, report.rows ?? []);
export const reportTotals = (report: Report) => parseRows(report, (Array.isArray(report.totals) ? report.totals : []).filter(row => (row.metricValues?.length ?? 0) > 0));
export function reportTruncated(report: Report): boolean {
  const rangeIndex = (report.dimensionHeaders ?? []).findIndex(h => h.name === 'dateRange');
  const rows = report.rows ?? [];
  const count = rangeIndex < 0 ? rows.length : new Set(rows.map(row => JSON.stringify((row.dimensionValues ?? []).filter((_, i) => i !== rangeIndex).map(v => v.value ?? '')))).size;
  return Number(report.rowCount ?? 0) > count;
}
export async function runGa4Batch<T>(scope: Ga4Scope, key: string, range: { startDate: string; endDate: string }, requests: Request[], parse: (reports: Report[]) => T) {
  return runGa4(scope, key, range, async (client, property) => {
    if (requests.length > 5 || !requests.length) throw new Ga4Failure('upstream_error');
    const [response] = await client.batchRunReports({ property, requests });
    const reports = response.reports ?? [];
    if (reports.length !== requests.length) throw new Ga4Failure('upstream_error');
    reports.forEach((report, i) => {
      if (!report) throw new Ga4Failure('upstream_error');
      const expectedMetrics = requests[i].metrics?.length ?? 0;
      const expectedDimensions = (requests[i].dimensions?.length ?? 0) + ((requests[i].dateRanges?.length ?? 0) > 1 ? 1 : 0);
      const totals = Array.isArray(report.totals) ? report.totals : [];
      for (const row of [...(report.rows ?? []), ...totals.filter(row => (row.metricValues?.length ?? 0) > 0 || (row.dimensionValues?.length ?? 0) > 0)]) {
        if ((report.dimensionHeaders?.length ?? 0) !== expectedDimensions || (row.dimensionValues?.length ?? 0) !== expectedDimensions || (row.metricValues?.length ?? 0) !== expectedMetrics || (row.metricValues ?? []).some(v => v.value == null || v.value === '' || !Number.isFinite(Number(v.value)))) throw new Ga4Failure('upstream_error');
      }
    });
    return parse(reports);
  });
}
