// app/(dashboard)/seo-audit/hooks/use-keyword-lists.ts
// 키워드 구역의 목록 4개(현재·이전 키워드, 최신·지난 순위)를 같은 기준 진단으로 맞춘다.
// 목록마다 따로 조회하므로 기준이 바뀌는 순간엔 서로 다른 기준의 응답이 섞일 수 있다(더 보기 커서 거절·포커스 재조회 포함).
'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { TopicBasis } from '@/types/seo';
import { invalidateSeoDomain } from './use-seo-audit';
import { useKeywords } from './use-seo-keywords';
import { useRankings } from './use-seo-rankings';

/** 기준 진단 ID. null = 기준 없음(확인됨), undefined = 아직 모름 */
type BasisId = string | null | undefined;

const basisOf = (page: object | undefined): BasisId =>
  page && 'basis' in page ? (page.basis as TopicBasis | null)?.auditId ?? null : undefined;

interface Options {
  domainId: string;
  previousOpen: boolean;
  historyOpen: boolean;
}

export function useKeywordLists({ domainId, previousOpen, historyOpen }: Options) {
  const qc = useQueryClient();
  const current = useKeywords(domainId, 'current');
  const previous = useKeywords(domainId, 'previous', previousOpen);
  const latest = useRankings(domainId, 'latest');
  const history = useRankings(domainId, 'history', historyOpen);

  const basisId = basisOf(current.first);
  // 닫힌 목록은 조회하지 않으므로 다시 열 때 비교한다. 지난 순위 기록은 기준 진단과 무관하다
  const known = [basisId, previousOpen ? basisOf(previous.first) : undefined, basisOf(latest.first)].filter((b) => b !== undefined);
  const mismatch = new Set(known).size > 1 ? JSON.stringify(known) : null;
  const busy = current.busy || previous.busy || latest.busy;

  // 조회가 모두 끝났는데도 기준이 다르면 다시 읽는다. 같은 어긋남엔 한 번만(재조회 실패 시 무한 반복 방지)
  const attempted = useRef<string | null>(null);
  useEffect(() => {
    if (busy) return;
    if (mismatch && attempted.current !== mismatch) invalidateSeoDomain(qc, domainId, ['overview', 'keywords', 'rankings']);
    attempted.current = mismatch;
  }, [busy, mismatch, qc, domainId]);

  const rows = useMemo(() => [...current.items, ...previous.items], [current.items, previous.items]);
  // 기준이 어긋난 동안(재조회 중·재조회 실패)은 서로 다른 기준의 행이 섞여 있다 → 화면이 유료 실행을 막는다(코덱스 MED)
  return { current, previous, latest, history, rows, basisId, mismatch: mismatch !== null };
}
