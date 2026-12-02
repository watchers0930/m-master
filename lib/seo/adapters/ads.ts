import type { VendorEnvelope } from "@/lib/external/dataforseo";
import { checkpointSchema, type FrozenInput } from "./types";
import { adsSchema, metricInput } from "./metric-contract";
import { metricRows, monthlyRows, uniqueIssues } from "./metric-response";
export function adsRequest(input: FrozenInput) {
  return { path: "keywords_data/google_ads/search_volume/live", body: [metricInput(input)], units: input.units! };
}
export function parseAds(response: VendorEnvelope, input: FrozenInput) {
  const {rows, issues} = metricRows(response, input, false);
  const adsMetrics = rows.map(r => {
    const parse = <T>(schema: {safeParse(v: unknown): {success: true; data: T} | {success: false}}, value: unknown): T | null => {
      const result = schema.safeParse(value ?? null);
      if (!result.success || result.data === null) issues.push("missing_or_invalid_ads_metric");
      return result.success ? result.data : null;
    };
    // CPC는 입찰 데이터가 없는 키워드에서 null로 온다(공급사에 데이터 없음) — 형식이 틀린 값만 수집 문제로 본다.
    //  명시적 null만 데이터 없음이고, 항목 자체가 없으면(응답 형식 변경 등) 수집 문제다.
    const cpc = adsSchema.shape.cpc.safeParse(r.cpc ?? null);
    issues.push(...(!cpc.success || r.cpc === undefined ? ["missing_or_invalid_ads_metric"] : cpc.data === null ? ["no_bid_data"] : []));
    return {keyword: r.keyword, cpc: cpc.success ? cpc.data : null,
      adCompetition: parse(adsSchema.shape.adCompetition, r.competition),
      searchVolume: parse(adsSchema.shape.searchVolume, r.search_volume),
      // Google Ads search_volume CPC is denominated in USD by contract.
      currency: parse(adsSchema.shape.currency, r.currency ?? "USD"), monthly: monthlyRows(r.monthly_searches, issues)};
  });
  return checkpointSchema.parse({adsMetrics, issues: uniqueIssues(issues)});
}
