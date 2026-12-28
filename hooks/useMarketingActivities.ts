// hooks/useMarketingActivities.ts — 활동(발행 + 직접 등록) 조회·등록·삭제와 무효화(설계 §5.2).
'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createActivity, deleteActivity, fetchActivities, type ActivityInput } from '@/hooks/marketingPerformanceApi';
import type { PerformanceDays } from '@/types/marketing-performance';

const ACTIVITIES_KEY = ['marketing-activities'] as const;

export function useMarketingActivities(days: PerformanceDays) {
  return useQuery({
    queryKey: [...ACTIVITIES_KEY, days],
    queryFn: ({ signal }) => fetchActivities(days, signal),
    retry: false,
  });
}

export function useCreateActivity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ActivityInput) => createActivity(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ACTIVITIES_KEY }),
  });
}

/** 다른 탭에서 이미 지운 활동(404)도 목록을 다시 읽어 맞춘다 */
export function useDeleteActivity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteActivity(id),
    onSettled: () => qc.invalidateQueries({ queryKey: ACTIVITIES_KEY }),
  });
}
