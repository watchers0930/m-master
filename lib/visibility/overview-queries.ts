import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { utcTimestamp } from "@/lib/sql-time";
import type { CompetitorRow } from "@/types/visibility-overview";
import type { SnapshotStatus } from "@/types/visibility";
import { sampleFacts } from "./sample-sql";
import { scopeSql, rangeEnd, type Scope } from "./overview-scope";
import type { CellCounts } from "./question-table";
import type { SourceGroup } from "./source-ranking";

export type CountRow = CellCounts & { day: string | null; isDay: number };
export async function overviewQueries(ownerId: string, f: Scope) {
  const base = scopeSql(ownerId, f);
  const now = new Date();
  // Replace only the time boundaries while keeping the same historical capture filters.
  const afterSql = Prisma.sql`WITH filtered AS (
    SELECT s.id, s.captured_at FROM visibility_snapshots s JOIN visibility_queries q ON q.id=s.query_id
    WHERE q.owner_id=${ownerId} AND COALESCE(s.capture_config->>'market', q.market)=${f.market}
      AND s.captured_at > ${utcTimestamp(rangeEnd(f.to))} AND s.captured_at <= ${utcTimestamp(now)}
      ${f.queryId ? Prisma.sql`AND q.id=${f.queryId}` : Prisma.empty}
      ${f.domainId ? Prisma.sql`AND (CASE WHEN s.capture_config IS NULL THEN q.domain_id ELSE s.capture_config->>'domainId' END)=${f.domainId}` : Prisma.empty}
      ${f.engine ? Prisma.sql`AND s.engine=${f.engine}` : Prisma.empty}
  )`;
  const [counts, sources, competitors, attempts, afterRows] = await Promise.all([
    prisma.$queryRaw<CountRow[]>(Prisma.sql`${base}${sampleFacts}
      SELECT query_id AS "queryId", engine, to_char(captured_at + interval '9 hours','YYYY-MM-DD') AS day,
        GROUPING(query_id)::int AS "isDay", count(*)::int AS attempts,
        count(*) FILTER (WHERE valid AND mentioned)::int AS mentioned, count(*) FILTER (WHERE valid)::int AS "mentionValid",
        count(*) FILTER (WHERE cv AND cited)::int AS cited, count(*) FILTER (WHERE cv)::int AS "citationValid",
        count(*) FILTER (WHERE status='ok' AND NOT valid AND fail_reason='branded_query')::int AS "brandExcluded",
        count(*) FILTER (WHERE status='ok' AND NOT valid AND fail_reason IS DISTINCT FROM 'branded_query')::int AS unresolved,
        count(*) FILTER (WHERE status='no_result')::int AS "noResult", count(*) FILTER (WHERE status='failed')::int AS failed,
        count(*) FILTER (WHERE status='pending')::int AS pending
      FROM facts GROUP BY GROUPING SETS ((query_id,engine), (to_char(captured_at + interval '9 hours','YYYY-MM-DD')))`),
    prisma.$queryRaw<SourceGroup[]>(Prisma.sql`${base}
      SELECT min(c.item->>'url') AS url, s.captured_domain AS domain, count(*)::int AS count
      FROM filtered s CROSS JOIN LATERAL jsonb_array_elements(s.citations) c(item) WHERE s.status='ok'
      GROUP BY substring(c.item->>'url' from '^[^:]+://([^/?#]+)'), s.captured_domain,
        (c.item->>'url' ~ '[[:space:]]' OR position(chr(92) in c.item->>'url') > 0),
        substring(lower(c.item->>'url') from '^([^:]+)://')`),
    prisma.$queryRaw<CompetitorRow[]>(Prisma.sql`${base}, subjects AS (
      SELECT s.id, s.query_id, m.label, bool_and(m.resolvable) AS valid, bool_or(m.mentioned) AS mentioned, bool_or(m.resolvable AND m.cited) AS cited
      FROM filtered s JOIN visibility_mentions m ON m.snapshot_id=s.id WHERE s.status='ok' AND m.subject='competitor' GROUP BY s.id,s.query_id,m.label
    ) SELECT label, count(*) FILTER (WHERE valid AND mentioned)::int AS "mentionedCount", count(*) FILTER (WHERE valid)::int AS "validSamples",
      count(DISTINCT query_id) FILTER (WHERE valid)::int AS "questionCount", count(*) FILTER (WHERE valid AND mentioned)::float / NULLIF(count(*) FILTER (WHERE valid),0) AS "mentionRate",
      bool_or(cited) AS cited FROM subjects GROUP BY label ORDER BY "mentionedCount" DESC,label LIMIT 100`),
    prisma.$queryRaw<{ at: Date; status: SnapshotStatus; lastSuccess: Date | null }[]>(Prisma.sql`${base}
      SELECT s.captured_at AS at, s.status, (SELECT max(captured_at) FROM filtered WHERE status='ok') AS "lastSuccess"
      FROM filtered s ORDER BY s.captured_at DESC,s.id DESC LIMIT 1`),
    prisma.$queryRaw<{ attempts: number; lastAt: Date | null }[]>(Prisma.sql`${afterSql} SELECT count(*)::int AS attempts,max(captured_at) AS "lastAt" FROM filtered`),
  ]);
  return { counts, sources, competitors, attempts, afterRows };
}
