import type { VendorEnvelope } from "@/lib/external/dataforseo";
import { array, object, type FrozenInput } from "./types";
import { metricInput, monthSchema, normalizeMetricKeyword } from "./metric-contract";
export function metricRows(response: VendorEnvelope, input: FrozenInput, nested: boolean) {
  metricInput(input);
  const results = response.tasks?.flatMap(t => t.result ?? []) ?? [];
  const rows = nested ? results.flatMap(r => array(object(r).items)) : results;
  const wanted = new Set(input.keywords), seen = new Set<string>(), issues: string[] = [];
  const accepted: Record<string, unknown>[] = [];
  for (const value of rows) {
    const row = object(value);
    const key = typeof row.keyword === "string" ? normalizeMetricKeyword(row.keyword) : "";
    if (!wanted.has(key)) { issues.push("unexpected_keyword"); continue; }
    if (seen.has(key)) { issues.push("duplicate_keyword"); continue; }
    seen.add(key);
    if (row.location_code !== undefined && row.location_code !== input.location) { issues.push("location_mismatch"); continue; }
    accepted.push({ ...row, keyword: key });
  }
  for (const key of wanted) if (!seen.has(key)) issues.push("missing_keyword");
  // 일부 키워드가 빠지는 것은 '공급사에 데이터 없음'이지만, 절반 넘게 빠지면 공급사의 부분 실패로 본다(수집 문제).
  if ((wanted.size - seen.size) * 2 > wanted.size) issues.push("too_many_missing_keywords");
  if (!rows.length) issues.push("empty_result");
  return { rows: accepted, issues };
}
export function monthlyRows(raw: unknown, issues: string[], input?: FrozenInput) {
  if (raw == null) { issues.push("missing_months"); return []; }
  if (!Array.isArray(raw)) { issues.push("invalid_months"); return []; }
  const seen = new Set<string>();
  const rows = [];
  for (const value of raw) {
    const m = object(value);
    const parsed = monthSchema.safeParse({ year: m.year, month: m.month, volume: m.search_volume });
    if (!parsed.success) { issues.push("invalid_month"); continue; }
    const key = `${m.year}-${m.month}`;
    if (seen.has(key)) { issues.push("duplicate_month"); continue; }
    seen.add(key);
    const p = input?.targetPeriod;
    const index = parsed.data.year * 12 + parsed.data.month;
    if (p && (index < p.fromYear * 12 + p.fromMonth || index > p.toYear * 12 + p.toMonth)) continue;
    rows.push(parsed.data);
  }
  return rows.sort((a,b) => a.year-b.year || a.month-b.month);
}
/**
 * '공급사에 데이터 없음' — 요청은 정상 처리됐지만 공급사가 그 값을 갖고 있지 않은 경우(2026-12-02 운영 키워드 실측).
 * 수집 문제가 아니므로 작업을 '부분 완료'로 만들지 않는다(기록은 남긴다). 여기 없는 사유는 모두 수집 문제다.
 * - missing_keyword: 검색량이 작은 키워드는 응답에 아예 없다(10개 중 1개). 절반 넘게 빠지면 too_many_missing_keywords — 수집 문제.
 * - no_difficulty_data / no_bid_data: 난이도·클릭당 단가(CPC)가 명시적 null로 온다(50개 중 6개). 항목 자체가 없으면 수집 문제.
 * - latest_months_pending: 대상 기간의 가장 최근 달이 아직 집계 전이다(12월 초에 11월 없음). 2개월 이하이면서 기간의 1/4 이하일 때만.
 */
export const NO_DATA_ISSUES: ReadonlySet<string> = new Set(["missing_keyword", "no_difficulty_data", "no_bid_data", "latest_months_pending"]);
/** 최근 달 집계 지연으로 볼 수 있는 최대 개월 수. 이보다 많이 비면 수집 문제로 본다. */
export const PENDING_MONTHS_MAX = 2;
export const hasCollectionIssue = (issues: readonly string[] | undefined) => !!issues?.some((issue) => !NO_DATA_ISSUES.has(issue));
// Keep reasons bounded while retaining each failure class.
export const uniqueIssues = (issues: string[]) => [...new Set(issues)].sort();
