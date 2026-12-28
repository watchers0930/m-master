import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { KeywordCounts, TopicBasis } from "@/types/seo";
import { checkpointSchema, object } from "./adapters/types";
import { isOpportunity, normalizedKeyword } from "./keywords";

type BasisRow = { id: string; status: string; createdAt: Date; completedAt: Date | null; frozenConfig: unknown };
export async function topicScope(ownerId: string, domainId: string, market: string) {
  const [audits, keywords] = await Promise.all([
    prisma.$queryRaw<BasisRow[]>(Prisma.sql`SELECT id, status, "createdAt", "completedAt", "frozenConfig" FROM (SELECT a.id, a.status, a.created_at AS "createdAt", a.completed_at AS "completedAt", jsonb_build_object('keywords', a.frozen_config->'keywords') AS "frozenConfig", row_number() OVER (PARTITION BY (a.status IN ('completed', 'partial')) ORDER BY a.created_at DESC, a.id ASC) AS rn FROM seo_audits a JOIN domains d ON d.id = a.domain_id AND d.owner_id = ${ownerId} WHERE a.domain_id = ${domainId} AND a.market = ${market} AND a.scope = 'full' AND a.status IN ('completed', 'partial', 'pending', 'failed') AND a.frozen_config ? 'keywords') candidates WHERE rn = 1`),
    prisma.seoKeyword.findMany({ where: { domainId, market, domain: { ownerId }, reservationOnly: false }, select: { id: true, keyword: true, engine: true, normalizedKeyword: true, lastAuditId: true, searchVolume: true, rank: true, rankStatus: true } }),
  ]);
  const row = audits.find(a => a.status === "completed" || a.status === "partial");
  const attempt = audits.find(a => a.status === "pending" || a.status === "failed");
  const newer = attempt && (!row || attempt.createdAt > row.createdAt || (attempt.createdAt.getTime() === row.createdAt.getTime() && attempt.id < row.id)) ? attempt : null;
  const seeds = row ? object(row.frozenConfig).keywords : null;
  const basis: TopicBasis | null = row ? { auditId: row.id, status: row.status as TopicBasis["status"], createdAt: row.createdAt.toISOString(), completedAt: row.completedAt?.toISOString() ?? null, seedKeywords: Array.isArray(seeds) ? seeds.filter((s): s is string => typeof s === "string").slice(0, 20) : [] } : null;
  const tasks = row ? await prisma.seoTask.findMany({ where: { auditId: row.id, ownerId, audit: { domainId, market, domain: { ownerId } }, operation: { in: ["labs_ranked", "keywords_for_site", "naver_volume", "serp_google", "serp_naver"] } }, select: { resultCheckpoint: true } }) : [];
  const keys = new Set<string>();
  for (const task of tasks) {
    const result = checkpointSchema.safeParse(task.resultCheckpoint);
    if (result.success) for (const entry of [...result.data.metrics, ...result.data.observations]) keys.add(`${entry.engine}:${normalizedKeyword(entry.keyword)}`);
  }
  const current = keywords.filter(k => row && (k.lastAuditId === row.id || keys.has(`${k.engine}:${k.normalizedKeyword}`)));
  const currentIds = new Set(current.map(k => k.id));
  const previous = keywords.filter(k => !currentIds.has(k.id));
  return { basis, newerAttempt: newer ? { auditId: newer.id, status: newer.status as "pending" | "failed", at: newer.createdAt.toISOString() } : null, current, previous };
}
export function keywordCounts(rows: { searchVolume: number | null; rank: number | null; rankStatus: string | null }[]): KeywordCounts {
  return { total: rows.length, opportunities: rows.filter(isOpportunity).length };
}
