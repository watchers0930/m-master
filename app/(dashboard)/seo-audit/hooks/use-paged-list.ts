// app/(dashboard)/seo-audit/hooks/use-paged-list.ts
// 커서 목록 공용 훅 — 키워드(현재·이전)와 순위(최신·이력)가 같은 규칙을 쓴다.
// - 더 보기 도중 기준 진단이 바뀌면 서버가 커서를 400 으로 거절한다 → 요약과 첫 페이지부터 다시 읽는다(재설계 §3.2).
// - 이미 불러온 행이 있으면 재조회·더 보기 실패가 그 행을 지우지 않는다(failure 로 따로 알린다).
'use client';

import { useMemo } from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import type { Paginated } from '@/types/seo';
import { SeoApiError, errorText } from '../api';

export interface PagedList<T, P extends Paginated<T> = Paginated<T>> {
  items: T[];
  /** 첫 페이지(기준 진단·개수). 아직 없으면 undefined */
  first: P | undefined;
  loading: boolean;
  /** 보여줄 행이 하나도 없는 조회 실패 */
  error: string | null;
  /** 행은 있으나 재조회·더 보기에 실패 */
  failure: string | null;
  busy: boolean;
  hasMore: boolean;
  fetchingMore: boolean;
  loadMore: () => void;
  retry: () => void;
}

interface Options<P> {
  section: 'keywords' | 'rankings';
  params: { domainId: string };
  fetchPage: (cursor: string | undefined) => Promise<P>;
  enabled: boolean;
}

/** 커서 거절(기준 변경)인지. 목록 조건은 화면이 고정하므로 더 보기의 400 은 커서뿐이다 */
export const isCursorRejected = (err: unknown) => err instanceof SeoApiError && err.status === 400;

export function usePagedList<T, P extends Paginated<T>>({ section, params, fetchPage, enabled }: Options<P>): PagedList<T, P> {
  const qc = useQueryClient();
  const queryKey = ['seo', section, params];
  const query = useInfiniteQuery({
    queryKey,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => fetchPage(pageParam),
    getNextPageParam: (last: P) => last.nextCursor ?? undefined,
    enabled: enabled && !!params.domainId,
    retry: (count, err) => !isCursorRejected(err) && count < 1,
  });

  const pages = query.data?.pages;
  const items = useMemo(() => pages?.flatMap((p) => p.items) ?? [], [pages]);
  const message = errorText(query.error);

  const loadMore = async () => {
    const result = await query.fetchNextPage();
    if (!isCursorRejected(result.error)) return;
    void qc.invalidateQueries({ queryKey: ['seo', 'overview', params.domainId] });
    await qc.resetQueries({ queryKey, exact: true });
  };

  return {
    items,
    first: pages?.[0],
    loading: query.isPending,
    error: pages ? null : message,
    failure: pages ? message : null,
    busy: query.isFetching,
    hasMore: query.hasNextPage,
    fetchingMore: query.isFetchingNextPage,
    loadMore: () => { void loadMore(); },
    retry: () => { if (query.isFetchNextPageError) void loadMore(); else void query.refetch(); },
  };
}
