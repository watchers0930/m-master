import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { evidenceSchema } from '@/schemas/consulting';
import type { EvidenceRef } from '@/types/consulting';
import { renderEvidenceTokens } from './evidence-format';

export function firstSentence(text: string): string {
  const match = /[.!?](?=\s|$)/.exec(text);
  return (match ? text.slice(0, match.index + 1) : text).trim();
}
export async function summaryLines(ownerId: string, rows: { id: string; status: string; diagnosisSummary: string | null }[]): Promise<Map<string, string>> {
  const lines = rows.filter(r => r.status === 'completed' && r.diagnosisSummary !== null).map(r => ({ id: r.id, text: firstSentence(r.diagnosisSummary!) }));
  const ids = [...new Set(lines.flatMap(r => [...r.text.matchAll(/\{\{ev:([a-zA-Z0-9_.-]+)\}\}/g)].map(m => m[1])))];
  const evidence = new Map<string, Map<string, EvidenceRef>>();
  if (ids.length && lines.length) {
    try {
      const results = await prisma.$queryRaw<{ id: string; item: unknown }[]>(Prisma.sql`
        SELECT r.id, e.item FROM consulting_reports r
        CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(r.input_snapshot->'evidence') = 'array' THEN r.input_snapshot->'evidence' ELSE '[]'::jsonb END) e(item)
        WHERE r.owner_id = ${ownerId} AND r.id IN (${Prisma.join(lines.map(r => r.id))}) AND e.item->>'id' IN (${Prisma.join(ids)})`);
      for (const result of results) {
        const parsed = evidenceSchema.safeParse(result.item);
        if (parsed.success) { const map = evidence.get(result.id) ?? new Map(); map.set(parsed.data.id, parsed.data); evidence.set(result.id, map); }
      }
    } catch { console.error('[consulting] evidence lookup failed'); }
  }
  return new Map(lines.map(r => { const value = renderEvidenceTokens(r.text, evidence.get(r.id) ?? new Map()); return [r.id, value.length > 160 ? value.slice(0, 160) + '…' : value]; }));
}
