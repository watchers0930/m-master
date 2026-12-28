// app/(dashboard)/visibility/hooks/use-citations.ts
// 최신순 인용 무한 조회. 접힌 동안에는 조회하지 않는다.
'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { fetchCitations, type CitationFilters } from '../api';

export function useCitations(filters: CitationFilters, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ['visibility', 'citations', filters],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => fetchCitations(filters, pageParam, signal),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
    // 재조회는 불러온 페이지 전부를 다시 부른다 — 창을 오갈 때마다 반복하지 않는다
    refetchOnWindowFocus: false,
  });
}
