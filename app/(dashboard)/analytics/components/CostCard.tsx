'use client';

// 비용 카드 — 캠페인 광고비 합계와 가입당 비용, 보조 지표(클릭·네이버 전환).
import { formatKrw } from '@/lib/utils/krw';
import type { AdsSummary, PerformanceSummary } from '@/types/marketing-performance';
import { AdsMeta } from './BlockMeta';
import { DataBlockView, QueryArea, type QueryLike } from './DataBlockState';
import { Metric, SectionCard } from './SectionCard';
import { ADS_NO_DATA, COST_BASIS, COST_UNAVAILABLE, NOT_AVAILABLE, num } from './performance-text';

function CostBody({ ads, summary }: { ads: AdsSummary; summary: PerformanceSummary }) {
  const cost = summary.cost_per_signup;
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: 14 }}>
        <Metric
          label="광고비(VAT 별도)" value={formatKrw(ads.cost_krw)}
          sub={<>클릭 {num(ads.clk_cnt)}회 · 네이버 전환 {num(ads.ccnt)}건</>}
        />
        <Metric
          label="가입당 비용" value={cost.state === 'ok' ? formatKrw(cost.krw) : NOT_AVAILABLE}
          sub={cost.state === 'unavailable' ? COST_UNAVAILABLE[cost.reason] : undefined}
        />
      </div>
      <p style={{ fontSize: 12, color: 'var(--sub)' }}>
        가입당 비용: {COST_BASIS}<br />
        네이버 전환과 GA4 가입은 측정 기준이 달라 다르게 집계됩니다
      </p>
      <AdsMeta ads={ads} range={summary.period.current} />
    </>
  );
}

export function CostCard({ query }: { query: QueryLike<PerformanceSummary> }) {
  return (
    <SectionCard title="비용" desc="광고에 얼마를 썼나">
      <QueryArea query={query}>
        {(summary) => (
          <DataBlockView
            block={summary.ads} reasons={ADS_NO_DATA} errorText="광고 성과를 불러오지 못했습니다"
            onRetry={() => { void query.refetch(); }} busy={query.isFetching}
            render={(ads) => <CostBody ads={ads} summary={summary} />}
          />
        )}
      </QueryArea>
    </SectionCard>
  );
}
