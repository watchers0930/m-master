// app/(dashboard)/seo-audit/components/summary/SearchInflowItem.tsx
// 최근 30일 검색 유입 세션과 가입 이벤트. /analytics 출처 표의 '검색' 행과 같은 조회·캐시를 쓴다.
// 두 수치는 서로 다른 지표라 전환율을 계산하지 않는다. domainId 가 정해진 뒤에만 마운트한다(null 이면 서버가 다른 도메인으로 해석).
'use client';

import Link from 'next/link';
import { Ga4BlockView } from '@/components/ga4/Ga4BlockState';
import { useMarketingSources } from '@/hooks/useMarketingPerformance';
import { SOURCES_BEFORE_UTM, SOURCES_PARTIAL } from '@/lib/marketing-performance/text';
import type { SourcesData } from '@/types/marketing-performance';
import { Ga4Meta } from '../../../analytics/components/BlockMeta';
import { QueryArea } from '../../../analytics/components/DataBlockState';
import { NO_RECORD, countText } from '../../seo-text';
import { SummaryNote, SummaryValue } from './SummaryItem';

function SearchValue({ data }: { data: SourcesData }) {
  const row = data.rows.find((r) => r.channel === 'search');
  if (!row) return <SummaryValue color="var(--sub)">{NO_RECORD}</SummaryValue>;
  return (
    <>
      <SummaryValue>방문 {countText(row.sessions, '세션')} · 가입 {countText(row.sign_up, '건')}</SummaryValue>
      <SummaryNote>두 수치는 서로 다른 지표입니다. 가입은 이벤트 수입니다</SummaryNote>
    </>
  );
}

export function SearchInflowItem({ domainId }: { domainId: string }) {
  const query = useMarketingSources(30, domainId);
  return (
    <section className="card" aria-label="검색 유입과 가입" style={{ padding: '14px 16px', gap: 6 }}>
      <h3 style={{ fontSize: 12, fontWeight: 600, color: 'var(--sub)' }}>검색 유입과 가입 · 최근 30일</h3>
      <QueryArea query={query}>
        {({ sources, period }) => (
          <>
            <Ga4BlockView block={sources} onRetry={() => { void query.refetch(); }} render={(data) => <SearchValue data={data} />} />
            <Ga4Meta
              block={sources} range={period.current}
              notes={sources.state === 'ok'
                ? [...(sources.data.partial ? [SOURCES_PARTIAL] : []), ...(sources.data.before_utm ? [SOURCES_BEFORE_UTM] : [])]
                : []}
            />
          </>
        )}
      </QueryArea>
      <Link href="/analytics" className="seo-link" style={{ marginTop: 'auto', alignSelf: 'flex-start' }}>마케팅 성과 보기</Link>
    </section>
  );
}
