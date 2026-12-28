import { prisma } from "@/lib/prisma";
import { seoFreshness } from "@/lib/consulting/freshness-data";
import { freshness } from "@/lib/consulting/freshness";
import type { CheckStatus, SeoBlock, SeoOverviewDTO, TechnicalOverview, TopicOverview } from "@/types/seo";
import { ownedDomain } from "./data";
import { object } from "./adapters/types";
import { scoreView } from "./score-view";
import { keywordCounts, topicScope } from "./topic-scope";
import { latestRankings } from "./latest-rankings";
import { rankSummary } from "./rank-evidence";

async function technical(ownerId: string, domainId: string, market: string): Promise<SeoBlock<TechnicalOverview>> {
  const row = await prisma.seoAudit.findFirst({ where: { domainId, market, domain: { ownerId }, scope: { in: ["full", "technical"] }, status: "completed", completedAt: { not: null }, technicalScore: { not: null } }, select: { id: true, scope: true, mode: true, completedAt: true, technicalScore: true, coverage: true, scoreVersion: true, checks: true, frozenConfig: true }, orderBy: [{ completedAt: "desc" }, { id: "asc" }] });
  if (!row || !row.completedAt) return { state: "none" };
  const config = object(row.frozenConfig);
  const counts: Record<CheckStatus, number> = { fail: 0, warning: 0, unknown: 0, pass: 0, not_applicable: 0 };
  if (Array.isArray(row.checks)) for (const check of row.checks) { const status = object(check).status; if (typeof status === "string" && Object.hasOwn(counts, status)) counts[status as CheckStatus]++; }
  return { state: "ok", data: { auditId: row.id, scope: row.scope as TechnicalOverview["scope"], mode: row.mode as TechnicalOverview["mode"], completedAt: row.completedAt.toISOString(), crawledPages: typeof config.crawledPages === "number" ? config.crawledPages : null, requestedPages: typeof config.requestedPages === "number" ? config.requestedPages : null, score: scoreView(row.technicalScore, row.coverage, row.scoreVersion as "v1" | "v2"), counts } };
}
async function topic(ownerId: string, domainId: string, market: string): Promise<SeoBlock<TopicOverview>> {
  const scope = await topicScope(ownerId, domainId, market);
  let rankings: TopicOverview["rankings"] = { state: "none" };
  if (scope.basis) {
    try { const ids = scope.current.map(k => k.id); rankings = { state: "ok", data: rankSummary(ids, await latestRankings(ownerId, domainId, market, ids)) }; }
    catch { console.error("[seo overview] rankings failed"); rankings = { state: "error" }; }
  }
  return { state: "ok", data: { basis: scope.basis, newerAttempt: scope.newerAttempt, current: scope.basis ? keywordCounts(scope.current) : null, previous: keywordCounts(scope.previous), rankings } };
}
export async function seoOverview(ownerId: string, domainId: string): Promise<SeoOverviewDTO> {
  const domain = await ownedDomain(ownerId, domainId);
  const [fresh, tech, topics] = await Promise.all([
    seoFreshness(ownerId, domainId, domain.market).catch(() => { console.error("[seo overview] freshness failed"); return null; }),
    technical(ownerId, domainId, domain.market).catch((): SeoBlock<TechnicalOverview> => { console.error("[seo overview] technical failed"); return { state: "error" }; }),
    topic(ownerId, domainId, domain.market).catch((): SeoBlock<TopicOverview> => { console.error("[seo overview] topic failed"); return { state: "error" }; }),
  ]);
  const checkedAt = new Date().toISOString();
  return { domainId, market: domain.market as SeoOverviewDTO["market"], checkedAt, freshness: fresh ? freshness("seo", fresh.at, checkedAt, undefined, fresh.newerAttempt) : freshness("seo", null, checkedAt, "error"), technical: tech, topic: topics };
}
