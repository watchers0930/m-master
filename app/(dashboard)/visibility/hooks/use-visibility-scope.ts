// app/(dashboard)/visibility/hooks/use-visibility-scope.ts
// 조회 범위(시장·질문·엔진·기간)와 도메인 딥링크 상태. 화면에 쓰는 값은 모두 여기서 유도한다.
// - 딥링크 도메인은 소유 목록에서 확인될 때까지 ready=false 라 요약을 조회하지 않는다(잘못된 범위로 한 번 더 부르지 않게).
// - 고른 질문이 삭제되거나 범위 밖으로 바뀐 것이 확인되면 선택 자체를 지운다. 숨기기만 하면 되돌아왔을 때 필터가 되살아난다.
'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { MARKET_ENGINES } from '@/lib/market/constants';
import type { EngineId, Market, VisibilityQueryDTO } from '@/types/visibility';
import { DOMAIN_LIST_LIMIT, type OverviewFilters } from '../api';
import { DEFAULT_MARKET } from '../constants';
import { useDomains, useDomainById } from './use-domains';

export interface DateRange { from: string; to: string }
export interface FilterPatch { market?: Market; queryId?: string | null; engine?: EngineId | null }
/** linkedId: 고를 당시의 딥링크 도메인. 다른 도메인으로 넘어오면 이전 선택을 쓰지 않는다. */
interface Picked {
  linkedId: string | null;
  market?: Market;
  engine?: EngineId | null;
  /** 고를 당시의 질문. 덜 불러온 목록에서 밀려나도 선택을 유지한다 */
  question?: VisibilityQueryDTO | null;
}

/** complete: queries가 전체 질문인지. false면 목록에 없는 질문을 삭제된 것으로 보지 않는다. */
export function useVisibilityScope(queries: VisibilityQueryDTO[], complete: boolean) {
  const linkedId = useSearchParams().get('domainId') || null;
  const domains = useDomains(!!linkedId);
  const [picked, setPicked] = useState<Picked>({ linkedId });
  const [range, setRange] = useState<DateRange | null>(null); // null = 서버 기본 기간

  const listed = linkedId ? domains.data?.find((d) => d.id === linkedId) ?? null : null;
  // 오래된 캐시에 없다고 '없음'으로 단정하지 않는다 — 진행 중인 새 조회가 끝난 뒤에 판단한다
  const checked = domains.isFetchedAfterMount || !domains.isFetching;
  // 목록이 상한에 꽉 찼으면 목록 밖 도메인일 수 있다 → 아이디로 한 번 더 확인(코덱스 MED: 101번째 이후 딥링크)
  const truncated = (domains.data?.length ?? 0) >= DOMAIN_LIST_LIMIT;
  const lookup = useDomainById(linkedId, !!linkedId && !listed && !!domains.data && checked && truncated);
  const domain = listed ?? lookup.data ?? null;
  const lookupDone = !truncated || lookup.isFetched;
  const domainMissing = !!linkedId && !domain && !!domains.data && checked && !domains.isError && lookupDone && !lookup.isError;
  const domainError = !!linkedId && !domain ? (domains.isError ? domains.error : lookup.isError ? lookup.error : null) : null;

  const current: Picked = picked.linkedId === linkedId ? picked : { linkedId };
  const market = current.market ?? domain?.market ?? DEFAULT_MARKET;
  const ready = !linkedId || !!domain || domainMissing;
  const inScope = (q: VisibilityQueryDTO) => q.market === market && (!domain || q.domainId === domain.id);
  const chosen = current.question ?? null;
  const latest = chosen && (queries.find((q) => q.id === chosen.id) ?? (complete ? null : chosen));
  const selectedQuery = latest && inScope(latest) ? latest : null;
  // 도메인을 확인하는 동안(ready=false)은 시장이 임시값이라 판단하지 않는다
  if (ready && chosen && !selectedQuery) setPicked({ ...current, question: null });

  const loaded = queries.filter(inScope);
  const scopedQueries = selectedQuery && !loaded.includes(selectedQuery) ? [selectedQuery, ...loaded] : loaded;
  const engine = current.engine && MARKET_ENGINES[market].includes(current.engine) ? current.engine : null;

  const filters: OverviewFilters = { market, queryId: selectedQuery?.id ?? null, domainId: domain?.id ?? null, engine, range };

  return {
    ready,
    filters,
    domain,
    domainMissing,
    domainError,
    domainRetry: { busy: domains.isFetching, run: () => { void domains.refetch(); } },
    inScope,
    scopedQueries,
    selectedQuery,
    // 지금 적용 중인 값에서 시작한다 — 시장을 바꿔 풀린 엔진이 시장을 되돌릴 때 되살아나지 않게
    update: ({ queryId, ...patch }: FilterPatch) => setPicked({
      linkedId, market: current.market, engine, ...patch,
      question: queryId === undefined ? selectedQuery : scopedQueries.find((q) => q.id === queryId) ?? null,
    }),
    /** 이 화면에서 삭제한 질문. 덜 불러온 목록만으로는 삭제를 알 수 없어 직접 푼다 */
    forget: (queryId: string) => setPicked((p) => (p.question?.id === queryId ? { ...p, question: null } : p)),
    setRange,
  };
}
