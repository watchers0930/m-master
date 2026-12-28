// app/(dashboard)/visibility/hooks/use-question-list.ts
// 질문 목록 상태. 질문 필터와 수집 관리가 같은 조회·캐시를 쓴다(서버에 질문 검색이 없어 페이지를 이어 불러온다).
// 불러온 질문은 실패해도 남기고, '더 불러오기' 실패와 '새로 고침' 실패를 구분해 알린다.
'use client';

import type { VisibilityQueryDTO } from '@/types/visibility';
import { useVisibilityQueries } from './use-visibility-queries';

const PAGE_SIZE = 100; // 서버 상한

/** 목록이 있는데 최신이 아니거나 덜 불러왔을 때의 안내. refreshing = 실패한 새로 고침을 다시 하는 중 */
export type ListNotice = { kind: 'refreshing' } | { kind: 'refresh' | 'more'; message: string };

export function useQuestionList() {
  const list = useVisibilityQueries({ limit: PAGE_SIZE });
  const queries = list.data?.pages.flatMap((page) => page.data) ?? [];

  let notice: ListNotice | null = null;
  if (list.data && list.error && !list.isFetchingNextPage) {
    // 새 요청이 시작되면 실패 종류 표시가 바뀌므로(react-query) 진행 중에는 종류를 말하지 않는다
    notice = list.isFetching ? { kind: 'refreshing' } : { kind: list.isFetchNextPageError ? 'more' : 'refresh', message: list.error.message };
  }

  /**
   * wanted에 맞는 질문이 늘거나 끝날 때까지 다음 페이지를 부른다 — 다른 시장 질문만 온 페이지에서 멈추면 버튼이 고장으로 보인다.
   * cancelRefetch: false — 질문 변경 뒤의 새로 고침을 취소하면 앞 페이지가 옛 값으로 남는다.
   */
  const loadMore = async (wanted: (q: VisibilityQueryDTO) => boolean = () => true) => {
    const size = (data: typeof list.data) => data?.pages.reduce((sum, page) => sum + page.data.filter(wanted).length, 0) ?? 0;
    let before = size(list.data);
    if (list.isRefetchError) {
      // 새로 고침 실패를 남긴 채 다음 페이지가 성공하면 오류만 지워지고 앞 페이지는 옛 값이다 → 먼저 새로 고친다
      const refreshed = await list.refetch({ cancelRefetch: false });
      if (refreshed.isError) return;
      before = size(refreshed.data);
    }
    let result;
    do result = await list.fetchNextPage({ cancelRefetch: false });
    while (!result.isError && result.hasNextPage && size(result.data) <= before);
  };

  return {
    queries,
    /** 모든 질문을 불러왔는지. false면 목록에 없다고 '삭제됨'으로 단정할 수 없다 */
    complete: !!list.data && !list.hasNextPage,
    loading: list.isPending,
    /** 보여줄 목록이 아예 없는 실패 */
    error: list.data ? null : list.error,
    empty: !!list.data && queries.length === 0,
    notice,
    engineCosts: list.data?.pages[0]?.engineCosts ?? null,
    hasMore: list.hasNextPage,
    loadingMore: list.isFetchingNextPage,
    loadMore,
    refresh: () => { void list.refetch(); },
  };
}
