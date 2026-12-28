'use client';

// 맨 위 판정 카드 — 판정 문장, 가입 수와 전 기간 비교, 가입당 비용, 근거 수치. 판정은 서버가 정하고 여기서는 표시만 한다.
import type { ReactNode } from 'react';
import { Ga4BlockState } from '@/components/ga4/Ga4BlockState';
import { formatKrw } from '@/lib/utils/krw';
import type { PerformanceSummary, PeriodTotals } from '@/types/marketing-performance';
import { Ga4Meta } from './BlockMeta';
import { QueryArea, type QueryLike } from './DataBlockState';
import { SignupDonut } from './SignupDonut';
import { Metric, SectionCard } from './SectionCard';
import { cautionText, COST_BASIS, COST_UNAVAILABLE, NOT_AVAILABLE, num, rangeText, signed, signedPercent } from './performance-text';

const BASIS_ROWS: { key: keyof PeriodTotals; label: string }[] = [
  { key: 'sessions', label: '세션' },
  { key: 'form_start', label: '가입 폼 시작(form_start)' },
  { key: 'sign_up', label: '가입(sign_up)' },
];

/** 가입 수: 비교가 막혀도 현재 기간이 완전하면 현재 값은 보여준다(설계 §5.1) */
function signupMetric(s: PerformanceSummary): { value: string; sub: string } {
  if (s.signups) {
    const { current, previous, difference, change_rate: rate } = s.signups;
    const change = rate === null ? `전 기간 ${num(previous)}건` : signedPercent(rate);
    return { value: `${num(current)}건`, sub: `전 기간 대비 ${signed(difference)}건 · ${change}` };
  }
  if (s.ga4.state === 'ok' && s.ga4.data.current_complete) {
    return { value: `${num(s.ga4.data.current.sign_up)}건`, sub: '전 기간 데이터가 완전하지 않아 비교하지 않습니다' };
  }
  return { value: NOT_AVAILABLE, sub: '이번 기간 데이터가 완전하지 않습니다' };
}

function BasisTable({ summary }: { summary: PerformanceSummary }) {
  const { verdict: { basis }, ga4, period } = summary;
  if (!basis || ga4.state !== 'ok') return null;
  // 불완전한 기간의 수치는 근거로 쓰이지 않았다 → 숫자 대신 '—'
  const cell = (complete: boolean, n: number) => (complete ? num(n) : NOT_AVAILABLE);
  const th = { padding: '6px 8px', fontWeight: 600, textAlign: 'right' } as const;
  const td = { padding: '6px 8px', textAlign: 'right' } as const;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
        <caption className="sr-only">판정에 사용한 수치</caption>
        <thead>
          <tr style={{ color: 'var(--sub)', background: 'var(--n50)' }}>
            <th scope="col" style={{ ...th, textAlign: 'left' }}>판정 근거</th>
            <th scope="col" style={th}>이번 기간<br />{rangeText(period.current)}</th>
            <th scope="col" style={th}>전 기간<br />{rangeText(period.previous)}</th>
          </tr>
        </thead>
        <tbody>
          {BASIS_ROWS.map(({ key, label }) => (
            <tr key={key} style={{ borderBottom: '1px solid var(--n100)' }}>
              <th scope="row" style={{ ...td, textAlign: 'left', fontWeight: 500 }}>{label}</th>
              <td style={td}>{cell(ga4.data.current_complete, basis.current[key])}</td>
              <td style={td}>{cell(ga4.data.previous_complete, basis.previous[key])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function VerdictBody({ summary, domainSelect, onRetry }: { summary: PerformanceSummary; domainSelect: ReactNode; onRetry: () => void }) {
  const { verdict, signups, cost_per_signup: cost, ga4, period } = summary;
  const signup = signupMetric(summary);
  const first = ga4.state === 'ok'
    ? { measured: ga4.data.first_measured_on, signUp: ga4.data.sign_up_first_seen_on }
    : { measured: null, signUp: null };
  return (
    <>
      <p style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)', lineHeight: 1.4 }}>{verdict.sentence}</p>
      {ga4.state !== 'ok' && <Ga4BlockState block={ga4} domainSelect={domainSelect} onRetry={onRetry} />}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'center' }}>
        {signups && <SignupDonut signups={signups} />}
        <div style={{ flex: '1 1 260px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 14 }}>
            <Metric label="가입" value={signup.value} sub={signup.sub} />
            <Metric
              label="가입당 비용"
              value={cost.state === 'ok' ? formatKrw(cost.krw) : NOT_AVAILABLE}
              sub={<>{cost.state === 'unavailable' && <>{COST_UNAVAILABLE[cost.reason]}<br /></>}{COST_BASIS}</>}
            />
          </div>
          <BasisTable summary={summary} />
        </div>
      </div>
      <Ga4Meta block={ga4} range={period.current} notes={verdict.cautions.map((c) => cautionText(c, first))} />
    </>
  );
}

export function VerdictCard({ query, domainSelect }: { query: QueryLike<PerformanceSummary>; domainSelect: ReactNode }) {
  return (
    <SectionCard title="이번 기간 판정" desc="건수가 적을 때의 변화는 원인이나 통계적 의미를 뜻하지 않습니다">
      <QueryArea query={query}>
        {(summary) => <VerdictBody summary={summary} domainSelect={domainSelect} onRetry={() => { void query.refetch(); }} />}
      </QueryArea>
    </SectionCard>
  );
}
