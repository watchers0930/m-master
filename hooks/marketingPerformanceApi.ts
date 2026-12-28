// hooks/marketingPerformanceApi.ts — 마케팅 성과 화면 API 래퍼(설계 §3). 컴포넌트·훅에서 직접 fetch하지 않는다.
// - 성공 봉투 {data}를 벗기고, 오류 {error:{code,message}}는 PerformanceApiError로 옮긴다.
// - 미인증이면 미들웨어가 /login으로 돌려보내 200 HTML이 온다 → redirected/비JSON을 로그인 만료로 안내한다(§3.1).
// - 변이의 Origin은 브라우저가 자동 첨부한다(서버 requireOrigin).
import type {
  ActivitiesData, ActivityItem, ActivityKind, PerformanceDaily, PerformanceDays, PerformanceSources, PerformanceSummary,
} from '@/types/marketing-performance';

export class PerformanceApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'PerformanceApiError';
    this.status = status;
    this.code = code;
  }
}

export interface ActivityInput { title: string; url: string; kind: ActivityKind; activity_date: string }

export const SESSION_EXPIRED = '로그인이 만료되었습니다. 다시 로그인하세요.';

/** 방문자 분석(hooks/visitorsApi.ts)도 함께 쓴다 */
export async function send<T>(url: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { cache: 'no-store', ...init });
  } catch (error) {
    if (init.signal?.aborted) throw error; // 화면 이동·기간 변경으로 취소된 요청은 오류로 바꾸지 않는다
    throw new PerformanceApiError(0, 'network', '네트워크 오류로 요청하지 못했습니다. 연결을 확인하고 다시 시도하세요.');
  }
  if (res.redirected) throw new PerformanceApiError(401, 'unauthorized', SESSION_EXPIRED);

  let json: unknown;
  try {
    json = await res.json();
  } catch (error) {
    if (init.signal?.aborted) throw error;
    // 5xx의 HTML(시간 초과 등)까지 로그인 만료로 안내하면 원인을 잘못 알려주게 된다
    if (!res.ok) throw new PerformanceApiError(res.status, 'unknown', `요청 실패 (HTTP ${res.status})`);
    throw new PerformanceApiError(401, 'unauthorized', SESSION_EXPIRED);
  }

  const body = (json ?? {}) as { data?: T; error?: { code?: unknown; message?: unknown } };
  if (!res.ok || body.error || body.data === undefined) {
    const { code, message } = body.error ?? {};
    throw new PerformanceApiError(
      res.status,
      typeof code === 'string' ? code : 'unknown',
      typeof message === 'string' && message ? message : `요청 실패 (HTTP ${res.status})`,
    );
  }
  return body.data;
}

function scopeQuery(days: PerformanceDays, domainId: string | null): string {
  const q = new URLSearchParams({ days: String(days) });
  if (domainId) q.set('domain_id', domainId);
  return q.toString();
}

export const fetchPerformanceSummary = (days: PerformanceDays, domainId: string | null, signal?: AbortSignal) =>
  send<PerformanceSummary>(`/api/analytics/performance/summary?${scopeQuery(days, domainId)}`, { signal });

export const fetchPerformanceSources = (days: PerformanceDays, domainId: string | null, signal?: AbortSignal) =>
  send<PerformanceSources>(`/api/analytics/performance/sources?${scopeQuery(days, domainId)}`, { signal });

export const fetchPerformanceDaily = (days: PerformanceDays, domainId: string | null, signal?: AbortSignal) =>
  send<PerformanceDaily>(`/api/analytics/performance/daily?${scopeQuery(days, domainId)}`, { signal });

export const fetchActivities = (days: PerformanceDays, signal?: AbortSignal) =>
  send<ActivitiesData>(`/api/analytics/activities?days=${days}`, { signal });

export const createActivity = (input: ActivityInput) =>
  send<ActivityItem>('/api/analytics/activities', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  });

export const deleteActivity = (id: string) =>
  send<{ id: string; deleted: true }>(`/api/analytics/activities/${encodeURIComponent(id)}`, { method: 'DELETE' });
