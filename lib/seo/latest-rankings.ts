import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { SeoRankingDTO } from "@/types/seo";
import { rankVerdict } from "./rank-evidence";
import { utcTimestamp } from "@/lib/sql-time";

type Row = Omit<SeoRankingDTO, "verdict" | "capturedAt" | "sourceObservedAt"> & { capturedAt: Date; sourceObservedAt: Date | null };
export async function latestRankings(ownerId: string, domainId: string, market: string, ids: string[], page?: { engine?: string; device?: string; cursor: { at: string; id: string } | null; limit: number }): Promise<SeoRankingDTO[]> {
  if (!ids.length) return [];
  const rows = await prisma.$queryRaw<Row[]>(Prisma.sql`
    SELECT * FROM (SELECT DISTINCT ON (r.keyword_id, r.engine, r.device, r.source)
      r.id, r.keyword_id AS "keywordId", k.keyword, r.market, r.engine, r.device, r.rank,
      r.rank_absolute AS "rankAbsolute", r.matched_url AS "matchedUrl", r.status, r.source,
      r.source_observed_at AS "sourceObservedAt", r.returned_range AS "returnedRange",
      r.requested_pages AS "requestedPages", r.captured_at AS "capturedAt"
    FROM seo_rankings r JOIN seo_audits a ON a.id = r.audit_id AND a.domain_id = r.domain_id
    JOIN domains d ON d.id = r.domain_id AND d.owner_id = ${ownerId}
    JOIN seo_keywords k ON k.id = r.keyword_id AND k.domain_id = r.domain_id
    WHERE r.domain_id = ${domainId} AND r.market = ${market} AND r.keyword_id = ANY(${ids}::text[])
    ORDER BY r.keyword_id, r.engine, r.device, r.source, (r.status IN ('ranked','not_found_in_range')) DESC, r.captured_at DESC, r.id ASC) latest
    WHERE TRUE
    ${page?.engine ? Prisma.sql`AND engine = ${page.engine}` : Prisma.empty}
    ${page?.device ? Prisma.sql`AND device = ${page.device}` : Prisma.empty}
    ${page?.cursor ? Prisma.sql`AND ("capturedAt" < ${utcTimestamp(new Date(page.cursor.at))} OR ("capturedAt" = ${utcTimestamp(new Date(page.cursor.at))} AND id > ${page.cursor.id}))` : Prisma.empty}
    ORDER BY "capturedAt" DESC, id ASC
    ${page ? Prisma.sql`LIMIT ${page.limit + 1}` : Prisma.empty}`);
  return rows.map(row => ({ ...row, sourceObservedAt: row.sourceObservedAt?.toISOString() ?? null, capturedAt: row.capturedAt.toISOString(), verdict: rankVerdict(row) }));
}
