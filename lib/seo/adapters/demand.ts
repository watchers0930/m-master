import type { VendorEnvelope } from "@/lib/external/dataforseo";
import { checkpointSchema, object, type FrozenInput } from "./types";
import { metricInput } from "./metric-contract";
import { metricRows, monthlyRows, PENDING_MONTHS_MAX, uniqueIssues } from "./metric-response";
export function demandRequest(input: FrozenInput) {
  // Historical Labs has no date filter: targetPeriod is applied to normalized observations.
  return { path: "dataforseo_labs/google/historical_search_volume/live", body: [metricInput(input)], units: input.units! };
}
export function parseDemand(response: VendorEnvelope, input: FrozenInput) {
  const {rows, issues} = metricRows(response, input, true);
  const p = input.targetPeriod;
  if (!p) throw new Error("missing_metric_period");
  const expected = p.toYear*12+p.toMonth-(p.fromYear*12+p.fromMonth)+1;
  const demandPoints = rows.flatMap(r => {
    const months = monthlyRows(object(r.keyword_info).monthly_searches, issues, input);
    if (months.length < expected) {
      // 처음 달부터 빠짐없이 이어지고 끝의 최근 달만 비었으면 집계 지연이다. 중간이 비었거나 많이 비었으면 수집 문제.
      const from = p.fromYear*12+p.fromMonth;
      const missing = expected-months.length;
      // 빠진 달이 2개월 이하이면서 대상 기간의 1/4 이하일 때만(12개월 기간에서 최대 2개월 — 짧은 기간의 대부분이 빈 것은 지연이 아니다).
      const tailOnly = months.length > 0 && months.every((m, i) => m.year*12+m.month === from+i) && missing <= PENDING_MONTHS_MAX && missing*4 <= expected;
      issues.push(tailOnly ? "latest_months_pending" : "missing_target_months");
    }
    return months.map(m => ({...m, keyword: r.keyword, location: input.location}));
  });
  if (!demandPoints.length) issues.push("no_observed_months");
  return checkpointSchema.parse({demandPoints, issues: uniqueIssues(issues)});
}
