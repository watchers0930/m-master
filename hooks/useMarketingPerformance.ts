// hooks/useMarketingPerformance.ts — 마케팅 성과 화면의 GA4 포함 조회 3개(설계 §5.2).
// - 유입 카드와 출처 표는 useMarketingSources의 같은 쿼리키를 공유한다(요청 1회).
// - 자동 재시도·keepPreviousData 없음: 이전 기간 수치를 새 기간 이름 아래 보여주지 않는다.
'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchPerformanceDaily, fetchPerformanceSources, fetchPerformanceSummary } from '@/hooks/marketingPerformanceApi';
import { ga4QueryKeys } from '@/hooks/ga4QueryKeys';
import type { PerformanceDays } from '@/types/marketing-performance';

const STALE_TIME = 5 * 60 * 1000; // 서버 GA4 캐시와 같다

export function useMarketingSummary(days: PerformanceDays, domainId: string | null) {
  return useQuery({
    queryKey: ga4QueryKeys.marketingSummary(days, domainId),
    queryFn: ({ signal }) => fetchPerformanceSummary(days, domainId, signal),
    retry: false,
    staleTime: STALE_TIME,
  });
}

export function useMarketingSources(days: PerformanceDays, domainId: string | null) {
  return useQuery({
    queryKey: ga4QueryKeys.marketingSources(days, domainId),
    queryFn: ({ signal }) => fetchPerformanceSources(days, domainId, signal),
    retry: false,
    staleTime: STALE_TIME,
  });
}

export function useMarketingDaily(days: PerformanceDays, domainId: string | null) {
  return useQuery({
    queryKey: ga4QueryKeys.marketingDaily(days, domainId),
    queryFn: ({ signal }) => fetchPerformanceDaily(days, domainId, signal),
    retry: false,
    staleTime: STALE_TIME,
  });
}
