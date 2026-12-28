import type { VisitorScopeInfo, Compared, ReachState, VisitorSummary, VisitorLandings, VisitorDaily, VisitorPages, VisitorDevices, VisitorInflow } from '@/types/visitors';
import type { Ga4Provenance } from '@/types/ga4';
import { Ga4Failure } from './errors';
import { reportRows, reportTotals, reportTruncated, type Report } from './batch';
import { dateList } from './visitor-period';
import { isReturn, RETURN_SOURCES } from './visitor-rules';
const bad = () => { throw new Ga4Failure('upstream_error'); };
const truncated = reportTruncated;
const path = (s: string) => !s || s === '(not set)' ? null : s;
const date = (s: string) => /^\d{8}$/.test(s) ? s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8) : s;
const sum = (nums: number[]) => nums.reduce((a, b) => a + b, 0);
const ratio = (n: number, d: number) => d ? n / d : null;
function total(r: Report, index = 0, period?: string): number {
  const rows = reportTotals(r), row = period ? rows.find(x => x.dims.dateRange === period) : rows[0];
  if (row) return row.metrics[index];
  if (!reportRows(r).some(row => (!period || row.dims.dateRange === period) && row.metrics[index] !== 0)) return 0;
  return bad();
}
function value(r: Report, period?: string, index = 0) {
  const rows = reportRows(r);
  return (period ? rows.find(x => x.dims.dateRange === period) : rows[0])?.metrics[index] ?? 0;
}
function compared(current: number | null, previous: number | null, ok: boolean, difference = false): Compared {
  return { current, previous, change: ok && current !== null && previous !== null && (difference || previous !== 0) ? difference ? current - previous : (current - previous) / previous : null };
}
type PathRow = { path: string | null; sessions: number; reached: number | null };
/** 같은 경로(정리 후)를 합치고 세션 많은 순으로 — 도달 수는 둘 다 있을 때만 더한다 */
export function mergeByPath(rows: PathRow[]): PathRow[] {
  const map = new Map<string | null, PathRow>();
  for (const r of rows) {
    const cur = map.get(r.path);
    if (!cur) { map.set(r.path, { ...r }); continue; }
    cur.sessions += r.sessions;
    cur.reached = cur.reached === null || r.reached === null ? null : cur.reached + r.reached;
  }
  return [...map.values()].sort((a, b) => b.sessions - a.sessions);
}

export function quality(p: Ga4Provenance) {
  const q = p.quality;
  return p.completeness === 'complete' && !q.sampled && !q.thresholded && !q.truncatedRows && !q.dataLossFromOtherRow;
}
export function firstDate(reports: Report[]) {
  const raw = reportRows(reports[0])[0]?.dims.date;
  return raw && /^\d{8}$/.test(raw) ? date(raw) : null;
}
export function summaryAndLandings(reports: Report[], scope: VisitorScopeInfo, defined: boolean, first: string | null, provenance: Ga4Provenance): { summary: VisitorSummary; landings: VisitorLandings } {
  const [kpi, landing] = reports;
  const reachReport = defined ? reports[2] : null, signupReport = defined ? reports[3] : null;
  const touched = scope.excludeInternal ? reports[defined ? 4 : 2] : null;
  const cur = value(kpi, 'date_range_0'), prev = value(kpi, 'date_range_1');
  // 표본·임계값·행 잘림·부분 집계 중 하나라도 있으면 증감을 계산하지 않는다(설계: 비교 불가, 코덱스 MED)
  const q = provenance.quality;
  const comparison = !first || q.sampled || q.dataLossFromOtherRow || q.thresholded || q.truncatedRows || provenance.completeness !== 'complete' ? 'unknown' : scope.previous.from < first ? 'before_measurement' : 'ok';
  const ok = comparison === 'ok';
  const landingRows = reportRows(landing);
  const totalSessions = total(landing);
  const reachRows = reachReport ? reportRows(reachReport) : [];
  let state: ReachState = !defined ? 'not_defined' : reachReport && truncated(reachReport) ? 'truncated' : 'ok';
  const reached = (period: string) => reachReport ? total(reachReport, 0, period) : 0;
  const currReached = reached('date_range_0'), prevReached = reached('date_range_1');
  const currSignup = signupReport ? value(signupReport, 'date_range_0') : 0;
  const prevSignup = signupReport ? value(signupReport, 'date_range_1') : 0;
  const byLanding = new Map<string, number>();
  for (const r of reachRows.filter(r => r.dims.dateRange === 'date_range_0')) byLanding.set(r.dims.landingPage, (byLanding.get(r.dims.landingPage) ?? 0) + r.metrics[0]);
  if (state === 'ok' && (currReached > cur || prevReached > prev || currSignup > currReached || prevSignup > prevReached || landingRows.some(r => (byLanding.get(r.dims.landingPage) ?? 0) > r.metrics[0]))) state = 'inconsistent';
  const valid = state === 'ok';
  // 원본 값이 달라도 같은 경로(예: '(not set)'과 빈 값 → 기록 없음)는 한 줄로 합친다(갭 G1)
  const merged = mergeByPath(landingRows.map(r => {
    const p = path(r.dims.landingPage);
    return { path: p, sessions: r.metrics[0], reached: valid && p !== null ? byLanding.get(r.dims.landingPage) ?? 0 : null };
  }));
  const rows = merged.slice(0, 20).map(r => ({ ...r, reachRate: r.reached === null ? null : ratio(r.reached, r.sessions) }));
  const currentRate = ratio(currReached, cur), previousRate = ratio(prevReached, prev);
  return {
    summary: {
      sessions: compared(cur, prev, ok), engagementRate: compared(cur ? value(kpi, 'date_range_0', 1) : null, prev ? value(kpi, 'date_range_1', 1) : null, ok, true),
      averageSessionSeconds: compared(cur ? value(kpi, 'date_range_0', 2) : null, prev ? value(kpi, 'date_range_1', 2) : null, ok),
      reach: { state, reached: compared(valid ? currReached : null, valid ? prevReached : null, ok), rate: compared(valid ? currentRate : null, valid ? previousRate : null, ok, true),
        loginReturn: valid ? sum(reachRows.filter(r => r.dims.dateRange === 'date_range_0' && isReturn(r.dims.sessionSource, r.dims.sessionMedium)).map(r => r.metrics[0])) : null,
        signupScreen: valid ? currSignup : null },
      comparison, firstMeasuredOn: first, internalTouched: touched ? value(touched) : null,
    },
    // 기타 = 전체 − 표시한(합친 뒤) 행 — 합치기·잘림에도 표시 + 기타 = 전체(코덱스 MED)
    landings: { rows, totalSessions, otherSessions: Math.max(0, totalSessions - sum(rows.map(r => r.sessions))), reachState: state },
  };
}
export function dailyAndPages(reports: Report[], scope: VisitorScopeInfo, provenance: Ga4Provenance): { daily: VisitorDaily; pages: VisitorPages } {
  const first = firstDate(reports), clean = quality(provenance) && !truncated(reports[1]) && !truncated(reports[2]);
  const values = (r: Report) => new Map(reportRows(r).map(x => [date(x.dims.date), x.metrics[0]]));
  const sessions = values(reports[1]), views = values(reports[2]);
  const fill = (map: Map<string, number>, d: string) => map.get(d) ?? (clean && first && d >= first ? 0 : null);
  const points = dateList(scope.current.from, scope.current.to).map(d => ({ date: d, sessions: fill(sessions, d), views: fill(views, d) }));
  const titleMap = new Map<string, Map<string, number>>();
  for (const row of reportRows(reports[4])) {
    const title = row.dims.pageTitle;
    if (!title || title === '(not set)') continue;
    const titles = titleMap.get(row.dims.pagePath) ?? new Map<string, number>();
    titles.set(title, (titles.get(title) ?? 0) + row.metrics[0]); titleMap.set(row.dims.pagePath, titles);
  }
  const rows = reportRows(reports[3]).map(r => {
    const titles = [...(titleMap.get(r.dims.pagePath) ?? new Map<string, number>())].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return { path: r.dims.pagePath, title: titles[0]?.[0] ?? null, titleCount: titles.length, views: r.metrics[0], sessions: r.metrics[1] };
  });
  const totalViews = total(reports[3]);
  return { daily: { points }, pages: { rows, totalViews, otherViews: totalViews - sum(rows.map(r => r.views)), pathCount: Number(reports[3].rowCount ?? 0) } };
}
export function visitorDevices(reports: Report[]): VisitorDevices {
  const totalSessions = total(reports[0]);
  const shares = (report: Report, key: string) => reportRows(report).map(r => ({ label: r.dims[key], sessions: r.metrics[0], share: ratio(r.metrics[0], totalSessions) }));
  const allDevices = shares(reports[0], 'deviceCategory'), allBrowsers = shares(reports[1], 'browser');
  const devices = allDevices.slice(0, 10), browsers = allBrowsers.slice(0, 10);
  return { totalSessions, devices, browsers, otherDevices: sum(allDevices.slice(10).map(r => r.sessions)), otherBrowsers: sum(allBrowsers.slice(10).map(r => r.sessions)) };
}
export function visitorInflow(reports: Report[], scope: VisitorScopeInfo, provenance: Ga4Provenance, first: string | null): VisitorInflow {
  const totalSessions = total(reports[2]);
  // 복귀 세션은 복귀 출처만 거른 보고서(reports[3])로 센다 — 전체 출처 보고서(상위 500행)가 잘려도 빠지지 않게(코덱스 HIGH)
  const sources = reportRows(reports[2]), nonReturn = sources.filter(r => !isReturn(r.dims.sessionSource, r.dims.sessionMedium));
  const returnDaily = reportRows(reports[3]);
  const returnSessions = sum(returnDaily.map(r => r.metrics[0]));
  const partial = !quality(provenance) || reports.slice(2).some(truncated) || returnSessions > totalSessions;
  const baseSessions = Math.max(0, totalSessions - returnSessions);
  const rows = nonReturn.slice(0, 10).map(r => ({ source: r.dims.sessionSource, medium: r.dims.sessionMedium, sessions: r.metrics[0], share: ratio(r.metrics[0], baseSessions) }));
  // 기타 = 복귀 제외 전체 − 표시 행(잘린 행까지 포함해 복귀 + 표시 + 기타 = 전체)
  const shown = sum(rows.map(r => r.sessions));
  // 행 합이 전체보다 조금 클 수 있다(GA4 전체는 중복 없이 추정) — 부분 집계가 아니므로 경고하지 않고 기타만 0으로 둔다
  const otherSessions = Math.max(0, baseSessions - shown);
  const bySource = RETURN_SOURCES.map(source => {
    const sourceDaily = returnDaily.filter(r => r.dims.sessionSource.trim().toLowerCase() === source);
    const sessions = sum(sourceDaily.map(r => r.metrics[0]));
    const map = new Map<string, number>();
    for (const r of sourceDaily) { const d = date(r.dims.date); map.set(d, (map.get(d) ?? 0) + r.metrics[0]); }
    const daily = dateList(scope.current.from, scope.current.to).map(d => ({ date: d, sessions: map.get(d) ?? (quality(provenance) && !truncated(reports[3]) && first && d >= first ? 0 : null) }));
    const landings = mergeByPath(reportRows(reports[4]).filter(r => r.dims.sessionSource.trim().toLowerCase() === source).map(r => ({ path: path(r.dims.landingPage), sessions: r.metrics[0], reached: null }))).map(({ path, sessions }) => ({ path, sessions })).slice(0, 5);
    return { source, medium: 'referral' as const, sessions, daily, landings };
  });
  return { totalSessions, baseSessions, rows, otherSessions, partial, loginReturn: { sessions: returnSessions, shareOfTotal: ratio(returnSessions, totalSessions), bySource } };
}
