'use client';

// 출처별 기여 표 — 7개 출처의 세션·비중·가입 이벤트. 행 합계와 전체의 차이(미배분)를 숨기지 않는다.
import { Ga4BlockView } from '@/components/ga4/Ga4BlockState';
import type { PerformanceSources, SourcesData } from '@/types/marketing-performance';
import { Ga4Meta } from './BlockMeta';
import { QueryArea, type QueryLike } from './DataBlockState';
import { SectionCard } from './SectionCard';
import { ShareBar } from './ShareBar';
import { NOT_AVAILABLE, num, percent } from './performance-text';

const BEFORE_UTM = 'UTM 도입(2026-12-16) 전의 광고·블로그 유입은 검색이나 기타로 잡혔을 수 있습니다';
const PARTIAL = '부분 집계입니다. 출처별 합계가 전체와 다를 수 있습니다';

const left = { padding: '8px 6px', textAlign: 'left' } as const;
const right = { padding: '8px 6px', textAlign: 'right' } as const;
const rowLine = { borderBottom: '1px solid var(--n100)' } as const;

function Rows({ data }: { data: SourcesData }) {
  const { rows, totals, unallocated } = data;
  const hasGap = unallocated.sessions !== 0 || unallocated.sign_up !== 0;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', minWidth: 440, borderCollapse: 'collapse', fontSize: 12 }}>
        <caption className="sr-only">출처별 세션과 가입 이벤트</caption>
        <thead>
          <tr style={{ background: 'var(--n50)', color: 'var(--sub)' }}>
            <th scope="col" style={{ ...left, fontWeight: 600 }}>출처</th>
            <th scope="col" style={{ ...right, fontWeight: 600 }}>세션</th>
            <th scope="col" style={{ ...right, fontWeight: 600 }}>세션 비중</th>
            <th scope="col" style={{ width: '30%' }}><span className="sr-only">비중 막대</span></th>
            <th scope="col" style={{ ...right, fontWeight: 600 }}>가입</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.channel} style={rowLine}>
              <th scope="row" style={{ ...left, fontWeight: 600 }}>{r.label}</th>
              <td style={right}>{num(r.sessions)}</td>
              <td style={right}>{percent(r.session_share)}</td>
              <td style={{ padding: '8px 6px' }}><ShareBar ratio={r.session_share} /></td>
              <td style={right}>{num(r.sign_up)}</td>
            </tr>
          ))}
          {hasGap && (
            <tr style={{ ...rowLine, color: 'var(--sub)' }}>
              <th scope="row" style={{ ...left, fontWeight: 500 }}>출처를 나누지 못한 차이</th>
              <td style={right}>{num(unallocated.sessions)}</td>
              <td style={right}>{NOT_AVAILABLE}</td>
              <td />
              <td style={right}>{num(unallocated.sign_up)}</td>
            </tr>
          )}
        </tbody>
        <tfoot>
          <tr style={{ fontWeight: 700 }}>
            <th scope="row" style={left}>전체</th>
            <td style={right}>{num(totals.sessions)}</td>
            <td />
            <td />
            <td style={right}>{num(totals.sign_up)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export function SourceTable({ query }: { query: QueryLike<PerformanceSources> }) {
  return (
    <SectionCard title="출처별 기여" desc="가입은 이벤트 수이며 가입자 수가 아닙니다">
      <QueryArea query={query}>
        {({ sources, period }) => (
          <>
            <Ga4BlockView block={sources} onRetry={() => { void query.refetch(); }} render={(data) => <Rows data={data} />} />
            <Ga4Meta
              block={sources} range={period.current}
              notes={sources.state === 'ok' ? [...(sources.data.partial ? [PARTIAL] : []), ...(sources.data.before_utm ? [BEFORE_UTM] : [])] : []}
            />
          </>
        )}
      </QueryArea>
    </SectionCard>
  );
}
