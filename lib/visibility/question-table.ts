import { ENGINE_IDS } from "@/lib/market/constants";
import type { EngineId } from "@/types/visibility";
import type { EngineTotals, GroupSummary, MentionState, QuestionGroup, QuestionRow, SampleCounts } from "@/types/visibility-overview";
import { normalizeText } from "./text";

export type QueryInfo = { id: string; query: string; brandAliases: string[]; engines: string[]; current: boolean };
export type CellCounts = SampleCounts & { queryId: string; engine: EngineId };
const groups: QuestionGroup[] = ["brand", "service", "problem"];
const keys: (keyof SampleCounts)[] = ["attempts", "mentioned", "mentionValid", "cited", "citationValid", "brandExcluded", "unresolved", "noResult", "failed", "pending"];
export function emptyCounts(): SampleCounts { return { attempts: 0, mentioned: 0, mentionValid: 0, cited: 0, citationValid: 0, brandExcluded: 0, unresolved: 0, noResult: 0, failed: 0, pending: 0 }; }
function add(a: SampleCounts, b: SampleCounts) { for (const key of keys) a[key] += b[key]; }
function state(c: SampleCounts): MentionState { return c.mentionValid ? (c.mentioned ? "mentioned" : "zero") : c.brandExcluded ? "excluded" : "unmeasured"; }
export function classify(query: string, aliases: string[]): QuestionGroup {
  const text = normalizeText(query);
  if (aliases.some((a) => { const alias = normalizeText(a); return alias && text.includes(alias); })) return "brand";
  return /추천|앱|서비스|비교/u.test(text) ? "service" : "problem";
}
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
export function questionTable(queries: QueryInfo[], counts: CellCounts[], engineFilter?: EngineId) {
  const countsByQuery = new Map<string, CellCounts[]>();
  for (const c of counts) countsByQuery.set(c.queryId, [...(countsByQuery.get(c.queryId) ?? []), c]);
  const rows: QuestionRow[] = queries.map((q) => {
    const existing = countsByQuery.get(q.id) ?? [];
    const cells: EngineTotals[] = ENGINE_IDS.filter((e) => (!engineFilter || engineFilter === e) && ((q.current && q.engines.includes(e)) || existing.some((c) => c.engine === e))).map((engine) => {
      const cell: EngineTotals = { ...emptyCounts(), engine, configured: q.current && q.engines.includes(engine) };
      const found = existing.find((c) => c.engine === engine); if (found) add(cell, found);
      return cell;
    });
    const totals = emptyCounts(); for (const c of cells) add(totals, c);
    return { id: q.id, query: q.query, group: classify(q.query, q.brandAliases), current: q.current, totals, cells, mentionState: state(totals) };
  });
  rows.sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group) || Number(b.mentionState === "zero") - Number(a.mentionState === "zero") || compare(a.query, b.query) || compare(a.id, b.id));
  const summaries: GroupSummary[] = groups.map((group) => {
    const items = rows.filter((r) => r.group === group), totals = emptyCounts();
    for (const r of items) add(totals, r.totals);
    return { ...totals, group, questionCount: items.length, mentionMeasuredQuestions: items.filter((r) => r.totals.mentionValid > 0).length, citationMeasuredQuestions: items.filter((r) => r.totals.citationValid > 0).length, mentionState: state(totals), mentionRate: totals.mentionValid ? totals.mentioned / totals.mentionValid : null, citationRate: totals.citationValid ? totals.cited / totals.citationValid : null };
  });
  const engines: EngineTotals[] = ENGINE_IDS.filter((e) => rows.some((r) => r.cells.some((c) => c.engine === e))).map((engine) => {
    const total: EngineTotals = { ...emptyCounts(), engine, configured: false };
    for (const r of rows) { const c = r.cells.find((v) => v.engine === engine); if (c) { add(total, c); total.configured ||= c.configured; } }
    return total;
  });
  return { rows, groups: summaries, engines };
}
