'use client';

// 노출·유입·가입 단계·비용 2×2 배치. 좁은 화면에서는 1열이 된다.
import type { PerformanceSources, PerformanceSummary } from '@/types/marketing-performance';
import { CostCard } from './CostCard';
import type { QueryLike } from './DataBlockState';
import { ExposureCard } from './ExposureCard';
import { InflowCard } from './InflowCard';
import { SignupStepsCard } from './SignupStepsCard';

// 최소 폭을 절반(−간격)으로 잡아 넓어도 2열을 넘지 않게 한다
const COLUMNS = 'repeat(auto-fit, minmax(min(100%, max(300px, calc(50% - 7px))), 1fr))';

export function SummaryCards({ summary, sources }: { summary: QueryLike<PerformanceSummary>; sources: QueryLike<PerformanceSources> }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: COLUMNS, gap: 14 }}>
      <ExposureCard query={summary} />
      <InflowCard query={sources} />
      <SignupStepsCard query={summary} />
      <CostCard query={summary} />
    </div>
  );
}
