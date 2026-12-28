import { ownedDomain } from './data';
import { resolveGa4Scope } from '@/lib/ga4/scope';
import { summary } from '@/lib/marketing-performance/summary';
import { verdict as performanceVerdict, costPerSignup } from '@/lib/marketing-performance/verdict';
import type { ScopeResult } from '@/lib/ga4/scope';
import { performancePeriod } from '@/lib/marketing-performance/period';
import { RESERVE_KRW } from './prompt';
import { seoFreshness, geoFreshness } from './freshness-data';
import { freshness } from './freshness';
import { weeklyVerdict, weeklyEvidence, weeklyCautions } from './weekly-rules';
import { weeklyActions, adEfficiency } from './weekly-actions';
import type { WeeklyReviewDTO } from '@/types/consulting-weekly';
import type { PerformanceSummary } from '@/types/marketing-performance';

export async function weeklyReview(ownerId: string, domainId: string): Promise<WeeklyReviewDTO> {
  const domain = await ownedDomain(ownerId, domainId);
  const period = performancePeriod(30);
  const perf = async (): Promise<PerformanceSummary> => {
    let scopeFailed = false;
    const scope: ScopeResult = await resolveGa4Scope(ownerId, domainId).catch(() => {
      scopeFailed = true;
      console.error('[consulting] ga4 scope lookup failed');
      return { ok: false, reason: 'unmapped' };
    });
    const result = await summary(ownerId, domainId, scope, period);
    if (!scopeFailed) return result;
    const ga4 = { state: 'error', code: 'upstream_error', retryable: true } as const;
    return { ...result, ga4, verdict: performanceVerdict(ga4, period.previous.from, period.current.to), cost_per_signup: costPerSignup(ga4, result.ads) };
  };
  const [result, seo, geo] = await Promise.all([
    perf().catch((): PerformanceSummary => {
      console.error('[consulting] performance lookup failed');
      return { period, ga4: { state: 'error', code: 'upstream_error', retryable: true }, ads: { state: 'error', code: 'query_failed', retryable: true }, visibility: { state: 'error', code: 'query_failed', retryable: true }, verdict: { code: 'data_incomplete', sentence: '', basis: null, cautions: [] }, signups: null, steps: { state: 'held' }, cost_per_signup: { state: 'unavailable', reason: 'ga4_incomplete' } };
    }),
    seoFreshness(ownerId, domainId, domain.market).catch(() => { console.error('[consulting] seo lookup failed'); return null; }),
    geoFreshness(ownerId, domainId, domain.market).catch(() => { console.error('[consulting] geo lookup failed'); return undefined; }),
  ]);
  const checkedAt = new Date().toISOString();
  const verdict = weeklyVerdict(result), g = result.ga4, comparison = result.signups;
  return { domainId, ruleVersion:'weekly-v1', period: { days:30, current:period.current, previous:period.previous, timeZone:'Asia/Seoul' }, verdict,
    comparison: comparison ? { current:comparison.current, previous:comparison.previous, difference:comparison.difference, changeRate:comparison.change_rate } : null,
    evidence:weeklyEvidence(result), actions:weeklyActions(verdict, result.ads.state === 'ok', adEfficiency(result)), cautions:weeklyCautions(result),
    freshness: [freshness('seo', seo?.at ?? null, checkedAt, seo === null ? 'error' : undefined, seo?.newerAttempt ?? null),
      freshness('geo', geo ?? null, checkedAt, geo === undefined ? 'error' : undefined),
      freshness('ga4', g.state === 'ok' ? g.collected_at : null, checkedAt, g.state === 'error' ? 'error' : g.state !== 'ok' ? 'not_connected' : undefined)],
    checkedAt, reserveKrw:Math.ceil(RESERVE_KRW) };
}
