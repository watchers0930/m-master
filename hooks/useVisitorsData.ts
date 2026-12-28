// hooks/useVisitorsData.ts
// 방문자 분석 조회 상태 (GET /api/visitors/data · /realtime, 설계 §5.2).
// 기간·도메인·제외 설정·한국 날짜별 캐시. placeholderData를 쓰지 않아 이전 설정의 값이 새 설정 이름 아래 보이지 않는다.
'use client';

import { useQuery, type Query } from '@tanstack/react-query';
import { fetchRealtime, fetchVisitorsData } from '@/hooks/visitorsApi';
import { ga4QueryKeys } from '@/hooks/ga4QueryKeys';
import { useKstToday } from '@/hooks/useKstToday';
import type { VisitorPeriod, VisitorsData } from '@/types/visitors';

const DATA_TIMEOUT_MS = 20_000; // 서버 제한(15초)보다 길어야 배치 하나가 늦어도 나머지 블록을 받는다
const REALTIME_TIMEOUT_MS = 15_000;
const DATE_LAG_RETRY_MS = 60_000;
const DATE_LAG_MAX_FETCHES = 3; // 브라우저 시계가 크게 빠른 PC에서 끝없이 조회하지 않게 한다

/** 제한 시간을 넘기면 중단하고 한글 오류를 낸다. AbortSignal.any 는 구형 Safari 미지원 — 수동 연결 */
async function withTimeout<T>(signal: AbortSignal, ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const stop = () => controller.abort();
  const timer = setTimeout(() => { timedOut = true; stop(); }, ms);
  if (signal.aborted) stop();
  else signal.addEventListener('abort', stop, { once: true });
  try {
    return await run(controller.signal);
  } catch (error) {
    throw timedOut ? new Error(`${ms / 1000}초 안에 응답이 오지 않았습니다. 다시 시도하세요.`) : error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
}

/** 자정 직후 서버 시계가 늦어 어제까지의 기간을 받았으면 잠시 뒤 다시 조회한다(횟수 제한) */
export function dateLagInterval({ state }: Pick<Query<VisitorsData>, 'state'>, today: string): number | false {
  const behind = state.data !== undefined && state.data.scope.current.to < today;
  return behind && state.dataUpdateCount + state.errorUpdateCount < DATE_LAG_MAX_FETCHES ? DATE_LAG_RETRY_MS : false;
}

export function useVisitorsData(period: VisitorPeriod, domainId: string | null, excludeInternal: boolean) {
  const today = useKstToday();
  return useQuery<VisitorsData>({
    queryKey: ga4QueryKeys.visitors(period, domainId, excludeInternal, today),
    queryFn: ({ signal }) => withTimeout(signal, DATA_TIMEOUT_MS, (s) => fetchVisitorsData(period, domainId, excludeInternal, s)),
    staleTime: 5 * 60_000,
    refetchInterval: (query) => dateLagInterval(query, today),
    retry: false, // GA4 오류는 블록 상태로 오며, 요청 자체 실패는 사용자가 다시 시도
  });
}

export function useRealtimeVisitors(domainId: string | null) {
  return useQuery({
    queryKey: ga4QueryKeys.realtime(domainId),
    queryFn: ({ signal }) => withTimeout(signal, REALTIME_TIMEOUT_MS, (s) => fetchRealtime(domainId, s)),
    refetchInterval: 30_000,
    retry: false,
  });
}
