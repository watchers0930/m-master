import { Prisma } from "@prisma/client";
import { utcTimestamp } from "@/lib/sql-time";

export function filteredSamples(ownerId: string, f: { market: string; queryId?: string; domainId?: string; engine?: string; from: Date; to: Date }) {
  return Prisma.sql`WITH filtered AS (
    SELECT s.id, s.query_id, s.engine, s.status, s.fail_reason, s.captured_at, s.citations,
      CASE WHEN s.capture_config IS NULL THEN d.url ELSE s.capture_config->>'domain' END AS captured_domain
    FROM visibility_snapshots s JOIN visibility_queries q ON q.id = s.query_id LEFT JOIN domains d ON d.id=q.domain_id
    WHERE q.owner_id=${ownerId} AND COALESCE(s.capture_config->>'market',q.market)=${f.market}
      AND s.captured_at >= ${utcTimestamp(f.from)} AND s.captured_at <= ${utcTimestamp(f.to)}
      ${f.queryId ? Prisma.sql`AND q.id=${f.queryId}` : Prisma.empty}
      ${f.domainId ? Prisma.sql`AND (CASE WHEN s.capture_config IS NULL THEN q.domain_id ELSE s.capture_config->>'domainId' END)=${f.domainId}` : Prisma.empty}
      ${f.engine ? Prisma.sql`AND s.engine=${f.engine}` : Prisma.empty}
  )`;
}

/** Shared per-snapshot predicates; filtered must expose the referenced columns. */
export const sampleFacts = Prisma.sql`, facts AS (
  SELECT s.id, s.query_id, s.engine, s.captured_at, s.status, s.fail_reason,
    s.status = 'ok' AND EXISTS (SELECT 1 FROM visibility_mentions m WHERE m.snapshot_id=s.id AND m.subject='brand')
      AND NOT EXISTS (SELECT 1 FROM visibility_mentions m WHERE m.snapshot_id=s.id AND m.subject='brand' AND NOT m.resolvable) AS valid,
    s.status = 'ok' AND EXISTS (SELECT 1 FROM visibility_mentions m WHERE m.snapshot_id=s.id AND m.subject='domain' AND m.resolvable) AS cv,
    EXISTS (SELECT 1 FROM visibility_mentions m WHERE m.snapshot_id=s.id AND m.subject='brand' AND m.mentioned) AS mentioned,
    EXISTS (SELECT 1 FROM visibility_mentions m WHERE m.snapshot_id=s.id AND m.subject='domain' AND m.resolvable AND m.cited) AS cited
  FROM filtered s
)`;
