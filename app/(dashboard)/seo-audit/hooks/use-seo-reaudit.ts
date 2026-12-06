// app/(dashboard)/seo-audit/hooks/use-seo-reaudit.ts — 6-5 정기 재진단 주기 조회·변경(서버 상태만, 낙관 갱신 없음).
'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getReaudit, setReaudit, type ReauditDays } from '../api';

const KEY = ['seo', 'reaudit'] as const;

export function useSeoReaudit() {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: KEY, queryFn: getReaudit, retry: false });
  const save = useMutation({
    mutationFn: (days: ReauditDays) => setReaudit(days),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
  return { query, save };
}
