// app/(dashboard)/visibility/hooks/use-domains.ts
// 도메인 목록·생성 패칭·상태 (GET·POST /api/domains). 질문 생성 시 소유 도메인 연결용.
'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { listDomains, findDomain, createDomain, type CreateDomainBody } from '../api';

export function useDomains(enabled = true) {
  return useQuery({
    queryKey: ['visibility', 'domains'],
    queryFn: () => listDomains(),
    enabled,
  });
}

/** 딥링크 도메인이 꽉 찬 목록(상한)에 없을 때만 아이디로 한 번 더 확인한다 */
export function useDomainById(id: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ['visibility', 'domain', id],
    queryFn: () => findDomain(id as string),
    enabled: enabled && !!id,
  });
}

export function useCreateDomain() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateDomainBody) => createDomain(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['visibility', 'domains'] }),
  });
}
