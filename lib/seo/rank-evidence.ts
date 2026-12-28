import type { RankSummary, RankVerdict, SeoRankingDTO } from "@/types/seo";

export function rankVerdict(row: Pick<SeoRankingDTO, "source" | "status" | "rank" | "requestedPages" | "returnedRange">): RankVerdict {
  if (row.source === "labs") return "labs";
  if (!["ranked", "not_found_in_range"].includes(row.status) || (row.status === "ranked" && row.rank === null)) return "inconclusive";
  if (row.requestedPages !== 1) return "unverified";
  if (row.status === "ranked") return "inside";
  return row.returnedRange !== null && row.returnedRange > 0 ? "outside" : "unverified";
}

export function rankSummary(ids: string[], rows: SeoRankingDTO[]): RankSummary {
  const summary: RankSummary = { inside: 0, outside: 0, unverified: 0, inconclusive: 0, labsOnly: 0, unmeasured: 0, observedFrom: null, observedTo: null, checkedRange: null };
  const seen = new Map<string, { direct: boolean; labs: boolean }>();
  const dates: string[] = [], ranges: number[] = [];
  for (const row of rows) {
    const item = seen.get(row.keywordId) ?? { direct: false, labs: false };
    if (row.verdict === "labs") item.labs = true;
    else {
      item.direct = true;
      summary[row.verdict]++;
      if (row.verdict !== "inconclusive") dates.push(row.capturedAt);
      if (row.verdict === "outside" && row.returnedRange !== null) ranges.push(row.returnedRange);
    }
    seen.set(row.keywordId, item);
  }
  for (const id of ids) {
    const item = seen.get(id);
    if (!item) summary.unmeasured++;
    else if (!item.direct && item.labs) summary.labsOnly++;
  }
  dates.sort();
  summary.observedFrom = dates[0] ?? null;
  summary.observedTo = dates.at(-1) ?? null;
  if (ranges.length) summary.checkedRange = { min: Math.min(...ranges), max: Math.max(...ranges) };
  return summary;
}
