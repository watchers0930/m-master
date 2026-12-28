// app/(dashboard)/seo-audit/hooks/use-seo-rankings.ts
// 저장 순위 조회(GET ?view=, 무과금) + 최대 10조합 순위 갱신(POST, 과금).
// latest = 현재 주제 키워드의 최신 관측, history = 최근 30일 기록(서버 기본 기간).
'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Paginated, SeoLatestRankingPage, SeoRankingDTO } from '@/types/seo';
import { listRankings, refreshRankings, type RankingView, type RefreshRankingsBody } from '../api';
import { usePagedList } from './use-paged-list';
import { invalidateSeoDomain } from './use-seo-audit';

const PAGE_SIZE = 50;

export function useRankings(domainId: string, view: RankingView, enabled = true) {
  const params = { domainId, view, limit: PAGE_SIZE };
  return usePagedList<SeoRankingDTO, Paginated<SeoRankingDTO> | SeoLatestRankingPage>({
    section: 'rankings', params, enabled, fetchPage: (cursor) => listRankings({ ...params, cursor }),
  });
}

/** 최대 10조합 순위 갱신 (scope=ranking). 성공·실패 모두 조회 캐시 재검증(해당 도메인만). */
export function useRefreshRankings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RefreshRankingsBody) => refreshRankings(body),
    onSettled: (_data, _err, body) => invalidateSeoDomain(qc, body.domainId),
  });
}
