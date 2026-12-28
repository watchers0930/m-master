// app/(dashboard)/visibility/components/AiInflowCard.tsx
// AI 채널 방문과 가입 이벤트. /analytics 출처 표의 'AI' 행과 같은 조회·캐시를 쓴다. 전환율은 계산하지 않는다.
'use client';

import { Ga4BlockView } from '@/components/ga4/Ga4BlockState';
import { Ga4DomainSelect } from '@/components/ga4/Ga4DomainSelect';
import { useMarketingSources } from '@/hooks/useMarketingPerformance';
import { SOURCES_BEFORE_UTM, SOURCES_PARTIAL } from '@/lib/marketing-performance/text';
import type { PerformanceDays, SourcesData } from '@/types/marketing-performance';
import { Ga4Meta } from '../../analytics/components/BlockMeta';
import { QueryArea } from '../../analytics/components/DataBlockState';
import { NOT_MEASURED, count, type PeriodMatch } from '../visibility-text';

interface Props {
  days: PerformanceDays;
  /** 위 가시성 기간과 같은지. 요약을 못 받아 알 수 없으면 unknown */
  periodMatch: PeriodMatch;
  /** 가시성 범위의 도메인 */
  domainId: string | null;
  /** 범위에 도메인이 없고 GA4 도메인이 여러 개일 때 여기서만 고른 도메인. 기간을 바꿔도 유지되게 부모가 갖는다 */
  ga4DomainId: string | null;
  onGa4DomainChange: (id: string | null) => void;
}

const PERIOD_NOTE: Record<PeriodMatch, string | null> = {
  same: null,
  different: '가시성 기간과 다름',
  unknown: '가시성 요약을 불러오지 못해, 고른 기간과 같은지 확인할 수 없습니다',
};

function AiValue({ data }: { data: SourcesData }) {
  const row = data.rows.find((r) => r.channel === 'ai');
  return (
    <p style={{ fontSize: 18, fontWeight: 700, color: row ? 'var(--text)' : 'var(--sub)' }}>
      {row ? `방문 ${count(row.sessions)}세션 · 가입 이벤트 ${count(row.sign_up)}건` : NOT_MEASURED}
    </p>
  );
}

export function AiInflowCard({ days, periodMatch, domainId, ga4DomainId, onGa4DomainChange }: Props) {
  const query = useMarketingSources(days, domainId ?? ga4DomainId);
  const select = domainId ? undefined : <Ga4DomainSelect value={ga4DomainId} onChange={onGa4DomainChange} />;
  return (
    <section className="card" aria-labelledby="vis-inflow" style={{ padding: 16, gap: 8 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <h2 id="vis-inflow" style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>AI에서 들어온 방문과 가입 · 최근 {days}일</h2>
        {ga4DomainId && select /* 고른 뒤에도 바꿀 수 있게 */}
      </div>
      {PERIOD_NOTE[periodMatch] && <p style={{ fontSize: 12, fontWeight: 600, color: 'var(--amber-700)' }}>{PERIOD_NOTE[periodMatch]}</p>}
      <QueryArea query={query}>
        {({ sources, period }) => (
          <>
            <Ga4BlockView block={sources} domainSelect={ga4DomainId ? undefined : select} onRetry={() => { void query.refetch(); }} render={(data) => <AiValue data={data} />} />
            <Ga4Meta
              block={sources} range={period.current}
              notes={sources.state === 'ok'
                ? [...(sources.data.partial ? [SOURCES_PARTIAL] : []), ...(sources.data.before_utm ? [SOURCES_BEFORE_UTM] : [])]
                : []}
            />
          </>
        )}
      </QueryArea>
      <p style={{ fontSize: 12, color: 'var(--sub)' }}>위 질문에서 들어온 가입이라는 뜻은 아닙니다</p>
    </section>
  );
}
