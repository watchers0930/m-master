// app/(dashboard)/consulting/hooks/use-consulting-domain.ts
// 컨설팅 대상 도메인 선택 상태. 우선순위: 딥링크 ?domainId= > 마지막 선택(localStorage) > 첫 도메인.
'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Market } from '@/types/visibility';
import { readSelectedDomain, writeSelectedDomain } from '../../components/domain/selected-domain';
import { errorMessage } from '../api';
import { DEFAULT_MARKET } from '../constants';
import { useDomain, useDomains } from './use-domains';

export function useConsultingDomain(requestedId: string | null, requestedReportId: string | null) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // 같은 화면에서 다른 딥링크로 이동하면 다시 고른다. 도메인은 그대로고 리포트만 바뀐 링크도 포함한다 —
  // 그사이 직접 고른 다른 도메인에 머물면 링크의 리포트를 엉뚱한 도메인에서 찾는다.
  // 이미 그 도메인이면 유지한다(비우면 아래 화면이 다시 마운트되어 입력·생성 상태를 잃는다).
  const applied = useRef({ requestedId, requestedReportId });
  useEffect(() => {
    const prev = applied.current;
    const domainChanged = prev.requestedId !== requestedId;
    if (!domainChanged && prev.requestedReportId === requestedReportId) return;
    applied.current = { requestedId, requestedReportId };
    if (domainChanged || requestedId) setSelectedId((current) => (current === requestedId ? current : null));
  }, [requestedId, requestedReportId]);

  const domainsQuery = useDomains(search);
  // 딥링크 도메인은 불러온 목록 밖에 있어도 소유자 범위 단건 조회로 해석한다.
  const domainQuery = useDomain(selectedId ?? requestedId);
  const domains = useMemo(() => {
    const rows = domainsQuery.data?.pages.flatMap((page) => page.items) ?? [];
    const target = domainQuery.data;
    return target && !rows.some((d) => d.id === target.id) ? [target, ...rows] : rows;
  }, [domainsQuery.data, domainQuery.data]);

  useEffect(() => {
    if (selectedId) return;
    if (requestedId) {
      if (domainQuery.data?.id === requestedId) setSelectedId(requestedId);
    } else if (domains.length) {
      const stored = readSelectedDomain();
      setSelectedId(stored && domains.some((d) => d.id === stored) ? stored : domains[0].id);
    }
  }, [domains, selectedId, requestedId, domainQuery.data]);

  const selected = domains.find((d) => d.id === selectedId) ?? null;
  const market: Market = selected?.market ?? DEFAULT_MARKET;

  return {
    selectedId,
    url: selected?.url ?? null,
    market,
    select: (id: string) => {
      setSelectedId(id);
      writeSelectedDomain(id);
    },
    /** DomainBar 에 그대로 넘기는 표시 상태 */
    bar: {
      domains,
      loading: domainsQuery.isPending || (!!requestedId && !selectedId && domainQuery.isPending),
      error: errorMessage(domainsQuery.error ?? domainQuery.error),
      selectedId,
      defaultMarket: market,
      onRetry: () => {
        domainsQuery.refetch();
        if (selectedId ?? requestedId) domainQuery.refetch();
      },
      search,
      onSearch: setSearch,
      hasMore: !!domainsQuery.hasNextPage,
      fetchingMore: domainsQuery.isFetchingNextPage,
      onLoadMore: () => { domainsQuery.fetchNextPage(); },
    },
  };
}
