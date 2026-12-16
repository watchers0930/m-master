// app/(dashboard)/consulting/board/hooks/use-board-domain.ts
// 실행 보드 도메인 선택 상태. 컨설팅 화면의 도메인 조회 훅(소유자 범위 서버 조회)을 그대로 재사용한다(중복 구현 금지).
// 우선순위: 딥링크 ?domainId= > 마지막 선택(localStorage, 컨설팅 화면과 공유) > 첫 도메인. 소유 확인은 서버가 한다.
'use client';

import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { readSelectedDomain, writeSelectedDomain } from '../../../components/domain/selected-domain';
import { useDomain, useDomains } from '../../hooks/use-domains';

export function useBoardDomain() {
  const requestedId = useSearchParams().get('domainId');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const domainsQuery = useDomains(search);
  const domainQuery = useDomain(selectedId ?? requestedId ?? readSelectedDomain());

  const domains = useMemo(() => {
    const rows = domainsQuery.data?.pages.flatMap((p) => p.items) ?? [];
    const target = domainQuery.data;
    return target && !rows.some((d) => d.id === target.id) ? [target, ...rows] : rows;
  }, [domainsQuery.data, domainQuery.data]);

  useEffect(() => {
    if (selectedId) return;
    const wanted = requestedId ?? readSelectedDomain();
    if (wanted && domainQuery.data?.id === wanted) setSelectedId(wanted);
    else if (wanted && domainQuery.isPending) return; // 단건 확인 대기
    else if (domains.length) setSelectedId(domains[0].id);
  }, [selectedId, requestedId, domainQuery.data, domainQuery.isPending, domains]);

  const select = (id: string) => {
    setSelectedId(id);
    writeSelectedDomain(id);
  };

  return {
    selectedId,
    selected: domains.find((d) => d.id === selectedId) ?? null,
    domains,
    select,
    search,
    setSearch,
    domainsQuery,
    domainQuery,
  };
}
