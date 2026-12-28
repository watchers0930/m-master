// app/(dashboard)/seo-audit/components/summary/SeoSummary.tsx
// SEO 요약 다섯 항목의 배치. 요약 API 의 블록 상태를 항목 상태로 옮기기만 한다(한 항목의 실패가 다른 항목을 가리지 않는다).
'use client';

import type { SeoBlock, SeoOverviewDTO } from '@/types/seo';
import type { QueryLike } from '../../../analytics/components/DataBlockState';
import { FreshnessItem } from './FreshnessItem';
import { KeywordItem } from './KeywordItem';
import { RankingItem } from './RankingItem';
import { SearchInflowItem } from './SearchInflowItem';
import { RetryLine, type ItemState } from './SummaryItem';
import { TechnicalItem } from './TechnicalItem';

interface Props {
  domainId: string;
  query: QueryLike<SeoOverviewDTO>;
  canWrite: boolean;
  onOpenSettings: () => void;
}

const dataOf = <T,>(block: SeoBlock<T> | undefined): T | null => (block?.state === 'ok' ? block.data : null);

export function SeoSummary({ domainId, query, canWrite, onOpenSettings }: Props) {
  const { data, error } = query;
  const pending: ItemState = error ? 'error' : 'loading'; // 요약이 아직 없을 때의 상태
  const retry = { onRetry: () => { void query.refetch(); }, retrying: query.isFetching };
  const topic = dataOf(data?.topic);

  return (
    <section aria-labelledby="seo-summary-title" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <h2 id="seo-summary-title" className="seo-heading">SEO 요약</h2>
      {data && error && <RetryLine message={`새로 고치지 못해 이전에 불러온 값을 보여줍니다 — ${error.message}`} {...retry} />}
      <div className="seo-summary">
        <FreshnessItem freshness={data?.freshness ?? null} state={data ? 'ok' : pending} canWrite={canWrite} onOpenSettings={onOpenSettings} {...retry} />
        <SearchInflowItem domainId={domainId} />
        <TechnicalItem data={dataOf(data?.technical)} state={data?.technical.state ?? pending} {...retry} />
        <KeywordItem topic={topic} state={data?.topic.state ?? pending} {...retry} />
        <RankingItem data={dataOf(topic?.rankings)} state={topic?.rankings.state ?? data?.topic.state ?? pending} {...retry} />
      </div>
    </section>
  );
}
