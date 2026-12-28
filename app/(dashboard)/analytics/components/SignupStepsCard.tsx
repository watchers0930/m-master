'use client';

// 가입 단계 카드 — 세션·form_start·sign_up을 따로 센 건수. 순차 퍼널이나 이탈률로 표현하지 않는다.
import { Ga4BlockView } from '@/components/ga4/Ga4BlockState';
import type { Ga4Totals, PerformanceSummary, PeriodTotals, SignupSteps } from '@/types/marketing-performance';
import { Ga4Meta } from './BlockMeta';
import { QueryArea, type QueryLike } from './DataBlockState';
import { SectionCard } from './SectionCard';
import { ShareBar } from './ShareBar';
import { NOT_AVAILABLE, num, STEP_TEXT } from './performance-text';

const STEPS: { key: keyof PeriodTotals; label: string }[] = [
  { key: 'sessions', label: '세션' },
  { key: 'form_start', label: '가입 폼 시작' },
  { key: 'sign_up', label: '가입' },
];

function stepsText(steps: SignupSteps): string {
  if (steps.state === 'held') return '판단 보류 — 이번 기간 데이터가 완전하지 않습니다';
  if (steps.state === 'not_sequential') return '순차 퍼널 확인 불가';
  return `점검할 구간: ${STEP_TEXT[steps.check_step]} (${num(steps.drop)}건 차이)`;
}

function StepCounts({ totals }: { totals: Ga4Totals }) {
  // 측정 기록이 아예 없으면 0이 아니라 '모름'이다
  const known = totals.first_measured_on !== null;
  const max = Math.max(...STEPS.map((s) => totals.current[s.key]));
  return (
    <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12 }}>
      {STEPS.map(({ key, label }) => (
        <li key={key}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 3 }}>
            <span>{label}</span>
            <strong style={{ fontSize: 14 }}>{known ? num(totals.current[key]) : NOT_AVAILABLE}</strong>
          </div>
          <ShareBar ratio={known && max > 0 ? totals.current[key] / max : null} />
        </li>
      ))}
    </ul>
  );
}

export function SignupStepsCard({ query }: { query: QueryLike<PerformanceSummary> }) {
  return (
    <SectionCard title="가입 단계" desc="각각 따로 센 건수입니다. 같은 사람의 이동 순서가 아닙니다">
      <QueryArea query={query}>
        {({ ga4, steps, period }) => (
          <>
            <Ga4BlockView
              block={ga4} onRetry={() => { void query.refetch(); }}
              render={(totals) => (
                <>
                  <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{stepsText(steps)}</p>
                  <StepCounts totals={totals} />
                </>
              )}
            />
            <Ga4Meta block={ga4} range={period.current} notes={ga4.state === 'ok' && !ga4.data.current_complete ? ['이번 기간 전체가 집계된 값이 아닙니다'] : []} />
          </>
        )}
      </QueryArea>
    </SectionCard>
  );
}
