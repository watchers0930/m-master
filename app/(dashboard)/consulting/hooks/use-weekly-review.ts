// app/(dashboard)/consulting/hooks/use-weekly-review.ts
// 이번 주 판단 조회. page 아래에서 한 번만 부르고 카드와 생성 패널이 결과를 공유한다(설계 규칙 §5.1).
// keepPreviousData 를 쓰지 않는다 — 도메인을 바꿨을 때 이전 도메인의 값이 보이면 안 된다.
'use client';

import { useQuery } from '@tanstack/react-query';
import { ga4QueryKeys } from '@/hooks/ga4QueryKeys';
import { fetchWeeklyReview } from '../api';

const STALE_TIME = 5 * 60 * 1000; // 서버 GA4 캐시와 같다

export function useWeeklyReview(domainId: string | null) {
  return useQuery({
    queryKey: ga4QueryKeys.consultingWeekly(domainId),
    queryFn: ({ signal }) => fetchWeeklyReview(domainId as string, signal),
    enabled: !!domainId,
    retry: false,
    staleTime: STALE_TIME,
  });
}
