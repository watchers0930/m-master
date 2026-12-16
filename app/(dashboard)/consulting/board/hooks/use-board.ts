// app/(dashboard)/consulting/board/hooks/use-board.ts
// 실행 보드 목록·실행 기록 조회(react-query, cursor 무한 조회). 표시 마크업은 담지 않는다.
// 섹션·도메인별로 query key 를 나누고 AbortSignal 로 전환 전 응답이 덮지 않게 한다.
'use client';

import { useInfiniteQuery, type QueryClient } from '@tanstack/react-query';
import type { BoardItemKey } from '@/types/board';
import { getBoard, listActions } from '../api';
import type { BoardSection } from '../constants';

const PAGE = 20;

/** 보드 관련 캐시(목록·실행 기록·미리보기) 전체 무효화 — 실행·재확인 뒤 근거가 바뀌었을 수 있다. */
export function invalidateBoard(qc: QueryClient) {
  return qc.invalidateQueries({ queryKey: ['board'] });
}

export function useBoard(section: BoardSection, domainId: string | null) {
  const enabled = section === 'ads' || !!domainId;
  return useInfiniteQuery({
    queryKey: ['board', 'items', section, section === 'domain' ? domainId : null],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      getBoard({ section, domainId: section === 'domain' ? domainId ?? undefined : undefined, cursor: pageParam, limit: PAGE }, signal),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
  });
}

/** 항목 1개의 실행 기록 — 펼쳤을 때만 조회한다. */
export function useItemActions(itemKey: BoardItemKey, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ['board', 'actions', itemKey],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => listActions({ itemKey, cursor: pageParam, limit: 10 }, signal),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
  });
}
