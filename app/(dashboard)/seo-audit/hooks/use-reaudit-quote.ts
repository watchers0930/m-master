// app/(dashboard)/seo-audit/hooks/use-reaudit-quote.ts — 정기 재진단 1회 예상 비용 조회(읽기 전용, minteq 설계 §3.5).
// 필요할 때(켜기 확인·견적 보기)만 조회한다. 단가 기준 시각이 바뀔 수 있어 오래 캐시하지 않는다.
'use client';

import { useQuery } from '@tanstack/react-query';
import { getReauditQuote } from '../api';

export function useReauditQuote(enabled: boolean) {
  return useQuery({ queryKey: ['seo', 'reaudit', 'quote'], queryFn: getReauditQuote, enabled, retry: false, staleTime: 60_000 });
}
