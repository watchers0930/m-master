// hooks/visitorsApi.ts — 방문자 분석 API 래퍼(설계 §3). GA4 실패는 HTTP 오류가 아니라 블록 상태로 온다.
// 봉투 해석과 로그인 만료(미들웨어의 /login 이동) 처리는 마케팅 성과와 같은 send()를 쓴다.
import { PerformanceApiError, send, SESSION_EXPIRED } from '@/hooks/marketingPerformanceApi';
import type { Ga4Block } from '@/types/ga4';
import type { VisitorPeriod, VisitorsData } from '@/types/visitors';

export interface RealtimeData { active_users: number; timestamp: string }

/** 성공 응답인데 data가 없으면 로그인 만료로 본다(설계 §3.0) */
async function get<T>(url: string, signal?: AbortSignal): Promise<T> {
  const expired = () => new PerformanceApiError(401, 'unauthorized', SESSION_EXPIRED);
  const data = await send<T | null>(url, { signal }).catch((error: unknown) => {
    throw error instanceof PerformanceApiError && error.status === 200 ? expired() : error;
  });
  if (data === null) throw expired();
  return data;
}

export function fetchVisitorsData(period: VisitorPeriod, domainId: string | null, excludeInternal: boolean, signal?: AbortSignal) {
  const q = new URLSearchParams({ period, exclude_internal: String(excludeInternal) });
  if (domainId) q.set('domain_id', domainId);
  return get<VisitorsData>(`/api/visitors/data?${q}`, signal);
}

export function fetchRealtime(domainId: string | null, signal?: AbortSignal) {
  const q = domainId ? `?${new URLSearchParams({ domain_id: domainId })}` : '';
  return get<Ga4Block<RealtimeData>>(`/api/visitors/realtime${q}`, signal);
}
