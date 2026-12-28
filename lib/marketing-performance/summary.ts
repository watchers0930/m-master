import type { ScopeResult } from '@/lib/ga4/scope';
import type { PerformancePeriod, PerformanceSummary } from '@/types/marketing-performance';
import { ga4Totals } from './ga4-queries';
import { adsSummary } from './ads';
import { visibilitySummary } from './visibility';
import { verdict, signupComparison, costPerSignup } from './verdict';
import { signupSteps } from './signup-steps';
export async function summary(ownerId: string, domainId: string | undefined, scope: ScopeResult, period: PerformancePeriod): Promise<PerformanceSummary> {
  const [ga4, ads, visibility] = await Promise.all([
    scope.ok ? ga4Totals(scope.scope, period) : Promise.resolve({ state: scope.reason } as const),
    adsSummary(ownerId, period), visibilitySummary(ownerId, domainId, scope, period),
  ]);
  return { period, verdict: verdict(ga4, period.previous.from, period.current.to), signups: ga4.state === 'ok' ? signupComparison(ga4.data) : null,
    steps: ga4.state === 'ok' ? signupSteps(ga4.data) : { state: 'held' }, cost_per_signup: costPerSignup(ga4, ads), ga4, ads, visibility };
}
