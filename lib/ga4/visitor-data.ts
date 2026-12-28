import type { VisitorPeriod, VisitorsData } from '@/types/visitors';
import type { Ga4Block, Ga4Result } from '@/types/ga4';
import type { ScopeResult } from './scope';
import { toGa4Block } from './block';
import { runGa4Batch, reportTruncated, type Report } from './batch';
import { withGa4Request } from './auth';
import { visitorPeriod } from './visitor-period';
import { hasSignup } from './visitor-rules';
import { visitorRequests } from './visitor-requests';
import { firstDate, quality, summaryAndLandings, dailyAndPages, visitorDevices, visitorInflow } from './visitor-blocks';

function mapBlock<T>(result: Ga4Result<Report[]>, convert: (reports: Report[], provenance: Extract<Ga4Result<Report[]>, { status: 'success' }>['provenance']) => T): Ga4Block<T> {
  if (result.status !== 'success') return toGa4Block(result);
  try { return toGa4Block({ ...result, data: convert(result.data, result.provenance) }); }
  catch { return { state: 'error', code: 'upstream_error', retryable: true }; }
}
function markTruncated(result: Ga4Result<Report[]>, indices: number[]): Ga4Result<Report[]> {
  if (result.status !== 'success' || !indices.some(i => result.data[i] && reportTruncated(result.data[i]))) return result;
  return { ...result, provenance: { ...result.provenance, completeness: 'partial', quality: { ...result.provenance.quality, truncatedRows: true } } };
}
export async function visitorData(period: VisitorPeriod, resolved: ScopeResult, excludeInternal: boolean): Promise<VisitorsData> {
  const scope = visitorPeriod(period, excludeInternal, new Date());
  if (!resolved.ok) {
    const unavailable = { state: resolved.reason };
    return { scope, summary: unavailable, landings: unavailable, daily: unavailable, pages: unavailable, devices: unavailable, inflow: unavailable };
  }
  const defined = hasSignup(resolved.scope.host), requests = visitorRequests(scope, defined);
  const range = { startDate: scope.current.from, endDate: scope.current.to }, suffix = excludeInternal ? 'x' : 'all';
  const query = (key: string, reports: typeof requests.a) => runGa4Batch(resolved.scope, `visitors-${key}-v2:${suffix}`, range, reports, r => r);
  const [aRaw, bRaw, cRaw] = await withGa4Request(() => Promise.all([query('a', requests.a), query('b', requests.b), query('c', requests.c)]));
  const a = markTruncated(aRaw, defined ? [1, 2] : [1]);
  const b = markTruncated(bRaw, [1, 2]);
  const pages = markTruncated(bRaw, [3, 4]);
  const c = markTruncated(cRaw, [2, 3, 4]);
  const deviceResult = markTruncated(cRaw, [0, 1]);
  const first = b.status === 'success' ? firstDate(b.data) : null;
  const ablock = mapBlock(a, (reports, provenance) => summaryAndLandings(reports, scope, defined, first, provenance));
  const bblock = mapBlock(b, (reports, provenance) => dailyAndPages(reports, scope, provenance));
  const pageBlock = mapBlock(pages, (reports, provenance) => dailyAndPages(reports, scope, provenance));
  const fillFirst = bRaw.status === 'success' && quality(bRaw.provenance) ? first : null;
  const devices = mapBlock(deviceResult, reports => visitorDevices(reports));
  const inflow = mapBlock(c, (reports, provenance) => visitorInflow(reports, scope, cRaw.status === 'success' ? cRaw.provenance : provenance, fillFirst));
  const select = <T, K extends keyof T>(block: Ga4Block<T>, key: K): Ga4Block<T[K]> => block.state === 'ok' ? { ...block, data: block.data[key] } : block;
  return { scope, summary: select(ablock, 'summary'), landings: select(ablock, 'landings'), daily: select(bblock, 'daily'), pages: select(pageBlock, 'pages'), devices, inflow };
}
