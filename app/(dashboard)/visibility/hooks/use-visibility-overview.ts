// app/(dashboard)/visibility/hooks/use-visibility-overview.ts
// 요약 조회. 이전 조건의 수치를 새 조건 아래에 보여주지 않으려고 keepPreviousData를 쓰지 않는다.
'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchOverview, type OverviewFilters } from '../api';

export function useVisibilityOverview(filters: OverviewFilters, enabled: boolean) {
  return useQuery({
    queryKey: ['visibility', 'overview', filters],
    queryFn: ({ signal }) => fetchOverview(filters, signal),
    enabled,
  });
}
