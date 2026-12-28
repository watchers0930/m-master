import type { VisitorScopeInfo } from '@/types/visitors';
import type { Request } from './batch';
import { and, exclude, internal, pageView, reach, signup, returnFilter } from './visitor-rules';
export function visitorRequests(scope: VisitorScopeInfo, defined: boolean) {
  const range = (r: { from: string; to: string }) => ({ startDate: r.from, endDate: r.to });
  const current = [range(scope.current)], both = [range(scope.current), range(scope.previous)];
  const L = scope.excludeInternal ? exclude('landingPage') : undefined;
  const P = scope.excludeInternal ? exclude('pagePath') : undefined;
  const req = (dims: string[], metrics: string[], ranges = current, filter = L, limit?: number, total = false, sort?: string): Request => ({
    dateRanges: ranges, dimensions: dims.map(name => ({ name })), metrics: metrics.map(name => ({ name })),
    ...(filter ? { dimensionFilter: filter } : {}), ...(limit ? { limit } : {}),
    ...(total ? { metricAggregations: [1] } : {}),
    ...(sort ? { orderBys: [{ metric: { metricName: sort }, desc: true }] } : {}),
  });
  const a: Request[] = [
    req([], ['sessions', 'engagementRate', 'averageSessionDuration'], both),
    req(['landingPage'], ['sessions'], current, L, 500, true, 'sessions'),
    ...(defined ? [req(['landingPage', 'sessionSource', 'sessionMedium'], ['sessions'], both, and(L, pageView, reach), 2000, true),
      req([], ['sessions'], both, and(L, pageView, signup))] : []),
    ...(scope.excludeInternal ? [req([], ['sessions'], current, and(L, pageView, internal('pagePath')))] : []),
  ];
  const b: Request[] = [
    { ...req(['date'], ['sessions'], [{ startDate: '2020-10-01', endDate: scope.current.to }], undefined, 1), dimensionFilter: undefined, orderBys: [{ dimension: { dimensionName: 'date' } }] },
    req(['date'], ['sessions'], current, L, 400), req(['date'], ['screenPageViews'], current, and(L, P), 400),
    req(['pagePath'], ['screenPageViews', 'sessions'], current, and(L, P), 20, true, 'screenPageViews'),
    req(['pagePath', 'pageTitle'], ['screenPageViews'], current, and(L, P), 1000, false, 'screenPageViews'),
  ];
  const c: Request[] = [
    req(['deviceCategory'], ['sessions'], current, L, 1000, true, 'sessions'),
    req(['browser'], ['sessions'], current, L, 1000, true, 'sessions'),
    req(['sessionSource', 'sessionMedium'], ['sessions'], current, L, 500, true, 'sessions'),
    req(['sessionSource', 'date'], ['sessions'], current, and(L, returnFilter), 1000),
    req(['sessionSource', 'landingPage'], ['sessions'], current, and(L, returnFilter), 500, true, 'sessions'),
  ];
  return { a, b, c };
}
