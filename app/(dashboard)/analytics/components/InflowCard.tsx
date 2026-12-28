'use client';

// 유입 카드 — 전체 세션과 상위 출처 비중. 출처 표와 같은 조회 결과를 쓴다(요청 1회).
import { Ga4BlockView } from '@/components/ga4/Ga4BlockState';
import type { PerformanceSources, SourcesData } from '@/types/marketing-performance';
import { Ga4Meta } from './BlockMeta';
import { QueryArea, type QueryLike } from './DataBlockState';
import { Metric, SectionCard } from './SectionCard';
import { ShareBar } from './ShareBar';
import { num, percent } from './performance-text';

const TOP = 3;

function TopSources({ data }: { data: SourcesData }) {
  const top = data.rows.filter((r) => r.sessions > 0).sort((a, b) => b.sessions - a.sessions).slice(0, TOP);
  if (top.length === 0) return <p style={{ fontSize: 12, color: 'var(--sub)' }}>이 기간에 들어온 세션이 없습니다.</p>;
  return (
    <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12 }}>
      {top.map((r) => (
        <li key={r.channel}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 3 }}>
            <span>{r.label}</span>
            <span><strong>{percent(r.session_share)}</strong> <span style={{ color: 'var(--sub)' }}>{num(r.sessions)}</span></span>
          </div>
          <ShareBar ratio={r.session_share} />
        </li>
      ))}
    </ul>
  );
}

export function InflowCard({ query }: { query: QueryLike<PerformanceSources> }) {
  return (
    <SectionCard title="유입" desc="사이트에 어디서 들어왔나">
      <QueryArea query={query}>
        {({ sources, period }) => (
          <>
            <Ga4BlockView
              block={sources} onRetry={() => { void query.refetch(); }}
              render={(data) => (
                <>
                  <Metric label="전체 세션" value={num(data.totals.sessions)} sub={`많은 출처 ${TOP}개까지 표시 · 비중은 기타를 포함한 전체 세션 기준`} />
                  <TopSources data={data} />
                </>
              )}
            />
            <Ga4Meta block={sources} range={period.current} notes={sources.state === 'ok' && sources.data.partial ? ['일부만 집계된 값입니다'] : []} />
          </>
        )}
      </QueryArea>
    </SectionCard>
  );
}
