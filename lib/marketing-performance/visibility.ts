import { prisma } from '@/lib/prisma';
import { visibilityData } from '@/lib/visibility/data';
import { marketSchema } from '@/lib/market/schema';
import type { ScopeResult } from '@/lib/ga4/scope';
import type { DataBlock, PerformancePeriod, VisibilitySummary } from '@/types/marketing-performance';
export async function visibilitySummary(ownerId: string, domainId: string | undefined, scope: ScopeResult, period: PerformancePeriod): Promise<DataBlock<VisibilitySummary, 'no_domain' | 'no_samples'>> {
  try {
    const setting = !domainId && !scope.ok ? await prisma.setting.findUnique({ where: { ownerId }, select: { automationDomainId: true } }) : null;
    const id = domainId ?? (scope.ok ? scope.scope.domainId : setting?.automationDomainId);
    if (!id) return { state: 'no_data', reason: 'no_domain' };
    const domain = await prisma.domain.findFirst({ where: { id, ownerId }, select: { id: true, url: true, market: true } });
    if (!domain) return { state: 'no_data', reason: 'no_domain' };
    const market = marketSchema.parse(domain.market);
    const from = new Date(Date.parse(period.current.from + 'T00:00:00Z') - 9 * 3600000);
    const to = new Date(Date.parse(period.current.to + 'T00:00:00Z') + 15 * 3600000 - 1);
    const data = await visibilityData(ownerId, { market, domainId: id, from, to, citationLimit: 1 });
    const valid = data.engines.reduce((n, e) => n + e.validSamples, 0), mentioned = data.engines.reduce((n, e) => n + e.mentionedCount, 0);
    const cv = data.engines.reduce((n, e) => n + e.citationValidSamples, 0), cited = data.engines.reduce((n, e) => n + e.citedCount, 0);
    if (!valid && !cv) return { state: 'no_data', reason: 'no_samples' };
    const latest = data.engines.map(e => e.lastCapturedAt).filter((v): v is string => !!v).sort().at(-1) ?? null;
    return { state: 'ok', data: { domain: { id: domain.id, url: domain.url }, market, valid_samples: valid, mentioned_count: mentioned, mention_rate: valid ? mentioned / valid : null, citation_valid_samples: cv, cited_count: cited, citation_rate: cv ? cited / cv : null, last_captured_at: latest } };
  } catch (error) {
    console.error('[marketing-performance] visibility', { type: error instanceof Error ? error.name : 'unknown' });
    return { state: 'error', code: 'query_failed', retryable: true };
  }
}
