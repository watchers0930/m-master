// app/(dashboard)/seo-audit/hooks/use-seo-overview.ts
// SEO 요약 조회 (GET /api/seo/overview, 무과금). 블록별 실패는 data 안의 state 로 온다.
'use client';

import { useQuery } from '@tanstack/react-query';
import { getOverview } from '../api';

export function useSeoOverview(domainId: string | null) {
  return useQuery({
    queryKey: ['seo', 'overview', domainId],
    queryFn: () => getOverview(domainId as string),
    enabled: !!domainId,
  });
}
