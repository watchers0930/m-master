// app/(dashboard)/seo-audit/hooks/use-seo-keywords.ts
// 저장 키워드·수요·기회 조회(GET ?set=, 무과금) + bounded 리서치 실행(POST, 과금).
// 조회는 필터 범위 일괄(keyset) — 키워드마다 별도 최신 Ranking 조회 금지.
'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { SeoKeywordDTO, SeoKeywordSetPage } from '@/types/seo';
import { listKeywords, researchKeywords, type KeywordSet, type ResearchKeywordsBody } from '../api';
import { usePagedList } from './use-paged-list';
import { invalidateSeoDomain } from './use-seo-audit';

const PAGE_SIZE = 50;

export function useKeywords(domainId: string, set: KeywordSet, enabled = true) {
  const params = { domainId, set, limit: PAGE_SIZE };
  return usePagedList<SeoKeywordDTO, SeoKeywordSetPage>({
    section: 'keywords', params, enabled, fetchPage: (cursor) => listKeywords({ ...params, cursor }),
  });
}

/**
 * 리서치·볼륨 갱신 (scope=research). 성공·실패 모두 조회 캐시 재검증(해당 도메인만).
 * scope=research 는 Labs 순위도 저장할 수 있으므로 rankings 도 함께 무효화한다(리뷰 지적 8).
 */
export function useResearchKeywords() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ResearchKeywordsBody) => researchKeywords(body),
    onSettled: (_data, _err, body) => invalidateSeoDomain(qc, body.domainId),
  });
}
