'use client';

// 노출 카드 — 네이버 광고 노출과 AI 답변 언급률. 서로 다른 지표라 더하지 않고, 한쪽이 실패해도 다른 쪽은 보여준다.
import type { PerformanceSummary, VisibilitySummary } from '@/types/marketing-performance';
import { AdsMeta, BlockMeta } from './BlockMeta';
import { DataBlockView, QueryArea, type QueryLike } from './DataBlockState';
import { Metric, SectionCard } from './SectionCard';
import { ADS_NO_DATA, kstStamp, num, percent, VISIBILITY_NO_DATA } from './performance-text';

function VisibilityPart({ data, range }: { data: VisibilitySummary; range: PerformanceSummary['period']['current'] }) {
  return (
    <>
      <Metric
        label="AI 답변 언급률"
        value={percent(data.mention_rate)}
        sub={<>
          유효 표본 {num(data.valid_samples)}건 중 언급 {num(data.mentioned_count)}건<br />
          인용률 {percent(data.citation_rate)}(유효 표본 {num(data.citation_valid_samples)}건 중 {num(data.cited_count)}건)
        </>}
      />
      <BlockMeta source={`AI 가시성 표본 기준(${data.domain.url} · ${data.market})`} range={range} stamp={`최근 측정 ${kstStamp(data.last_captured_at)}`} />
    </>
  );
}

export function ExposureCard({ query }: { query: QueryLike<PerformanceSummary> }) {
  const retry = () => { void query.refetch(); };
  return (
    <SectionCard title="노출" desc="광고와 AI 답변에서 얼마나 보였나">
      <QueryArea query={query}>
        {({ ads, visibility, period }) => (
          <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {ads.state !== 'ok' && <div style={{ fontSize: 12, color: 'var(--sub)' }}>광고 노출</div>}
              <DataBlockView
                block={ads} reasons={ADS_NO_DATA} errorText="광고 성과를 불러오지 못했습니다" onRetry={retry} busy={query.isFetching}
                render={(data) => <><Metric label="광고 노출" value={`${num(data.imp_cnt)}회`} /><AdsMeta ads={data} range={period.current} /></>}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
              {visibility.state !== 'ok' && <div style={{ fontSize: 12, color: 'var(--sub)' }}>AI 답변 언급률</div>}
              <DataBlockView
                block={visibility} reasons={VISIBILITY_NO_DATA} errorText="AI 가시성을 불러오지 못했습니다" onRetry={retry} busy={query.isFetching}
                render={(data) => <VisibilityPart data={data} range={period.current} />}
              />
            </div>
          </>
        )}
      </QueryArea>
    </SectionCard>
  );
}
