import { prisma } from "@/lib/prisma";
import { performancePeriod } from "@/lib/marketing-performance/period";
import type { VisibilityOverview } from "@/types/visibility-overview";
import { checkScope, type Scope } from "./overview-scope";
import { overviewQueries } from "./overview-queries";
import { questionTable } from "./question-table";
import { sourceRanking } from "./source-ranking";
import { verdict, nextAction } from "./insight";

export async function visibilityOverview(ownerId: string, f: Scope): Promise<VisibilityOverview> {
  await checkScope(ownerId, f);
  const result = await overviewQueries(ownerId, f);
  const cells = result.counts.filter((c) => !c.isDay);
  const ids = [...new Set(cells.map((c) => c.queryId))];
  const queries = await prisma.visibilityQuery.findMany({
    where: { ownerId, OR: [{ id: { in: ids } }, { active: true, market: f.market, ...(f.queryId ? { id: f.queryId } : {}), ...(f.domainId ? { domainId: f.domainId } : {}), ...(f.engine ? { engines: { has: f.engine } } : {}) }] },
    select: { id: true, query: true, market: true, domainId: true, active: true, engines: true, brandAliases: true },
  });
  const table = questionTable(queries.map((q) => ({ ...q, current: q.active && q.market === f.market && (!f.queryId || q.id === f.queryId) && (!f.domainId || q.domainId === f.domainId) && (!f.engine || q.engines.includes(f.engine)) })), cells, f.engine);
  const sources = sourceRanking(result.sources);
  const inflowDays = ([7, 30, 90] as const).find((days) => { const p = performancePeriod(days).current; return p.from === f.from && p.to === f.to; });
  const last = result.attempts[0], after = result.afterRows[0];
  return {
    filters: { market: f.market, queryId: f.queryId ?? null, domainId: f.domainId ?? null, engine: f.engine ?? null, from: f.from, to: f.to, inflowDays: inflowDays ?? 30, inflowSamePeriod: !!inflowDays },
    lastAttempt: last ? { at: new Date(last.at).toISOString(), status: last.status } : null,
    lastSuccessAt: last?.lastSuccess ? new Date(last.lastSuccess).toISOString() : null,
    afterRange: after?.attempts && after.lastAt ? { attempts: after.attempts, lastAt: new Date(after.lastAt).toISOString() } : null,
    verdict: verdict(table.groups), groups: table.groups, engines: table.engines, questions: table.rows.slice(0, 300), questionsTruncated: table.rows.length > 300,
    sources, action: nextAction(table.rows, sources), competitors: result.competitors,
    trend: result.counts.filter((c) => c.isDay && c.day).sort((a, b) => a.day! < b.day! ? -1 : 1).map((c) => ({ date: c.day!, sov: c.mentionValid ? c.mentioned / c.mentionValid : null, citationRate: c.citationValid ? c.cited / c.citationValid : null, validSamples: c.mentionValid, citationValidSamples: c.citationValid })),
  };
}
