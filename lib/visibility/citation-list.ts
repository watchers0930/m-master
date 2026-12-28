import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { utcTimestamp } from "@/lib/sql-time";
import { filterHash } from "@/lib/seo/pagination";
import type { CitationPage } from "@/types/visibility-overview";
import type { EngineId } from "@/types/visibility";
import { citationHost } from "./normalize";
import { VisibilityError } from "./http";
import { checkScope, scopeSql, type Scope } from "./overview-scope";

const cursorSchema = z.strictObject({ at: z.iso.datetime(), id: z.string().cuid(), offset: z.number().int().positive(), filter: z.string().length(64) });
type Row = { id: string; ordinal: number; url: string; title: string | null; position: number; engine: EngineId; capturedAt: Date; domain: string | null };
export async function citationList(ownerId: string, f: Scope & { limit: number; cursor?: string }): Promise<CitationPage> {
  await checkScope(ownerId, f);
  const hash = filterHash({ ownerId, market: f.market, queryId: f.queryId ?? null, domainId: f.domainId ?? null, engine: f.engine ?? null, from: f.from, to: f.to });
  let cursor: z.infer<typeof cursorSchema> | null = null;
  if (f.cursor) {
    try {
      cursor = cursorSchema.parse(JSON.parse(Buffer.from(f.cursor, "base64url").toString("utf8")));
      if (cursor.filter !== hash) throw new Error();
    } catch { throw new VisibilityError("bad_request", "조회 조건과 일치하는 커서가 필요합니다.", 400); }
  }
  const rows = await prisma.$queryRaw<Row[]>(Prisma.sql`${scopeSql(ownerId, f)}
    SELECT s.id, c.ordinality::int AS ordinal, c.item->>'url' AS url, c.item->>'title' AS title,
      (c.item->>'position')::int AS position, s.engine, s.captured_at AS "capturedAt", s.captured_domain AS domain
    FROM filtered s CROSS JOIN LATERAL jsonb_array_elements(s.citations) WITH ORDINALITY c(item, ordinality)
    WHERE s.status='ok' ${cursor ? Prisma.sql`AND (s.captured_at,s.id,c.ordinality) < (${utcTimestamp(new Date(cursor.at))},${cursor.id},${cursor.offset})` : Prisma.empty}
    ORDER BY s.captured_at DESC,s.id DESC,c.ordinality DESC LIMIT ${f.limit + 1}`);
  const page = rows.slice(0, f.limit), last = page.at(-1);
  return { items: page.map((r) => { const host = citationHost(r.url); return { id: `${r.id}:${r.ordinal}`, url: r.url, title: r.title, position: r.position, engine: r.engine, capturedAt: new Date(r.capturedAt).toISOString(), host, isOwnDomain: !!host && host === r.domain }; }),
    nextCursor: rows.length > f.limit && last ? Buffer.from(JSON.stringify({ at: new Date(last.capturedAt).toISOString(), id: last.id, offset: last.ordinal, filter: hash })).toString("base64url") : null };
}
