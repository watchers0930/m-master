import { z } from "zod";
import { MARKET_LOCATIONS } from "@/lib/market/constants";
import type { FrozenInput } from "./types";
// Application safety ceilings, not claims about provider return lengths.
export const NEW_METRIC_KEYWORD_CAP = 50;
export const ADS_MONTHS_CAP = 48;
export const DEMAND_ROWS_PER_CHECKPOINT_CAP = 600;
export const METRIC_OPERATIONS = ["kw_difficulty", "kw_demand", "kw_ads"] as const;
/**
 * 한 번의 호출에 넣는 키워드 수. 광고 지표는 호출당 고정 과금($0.09, 키워드 수 무관)이라 한 번에 모두 넣는다 —
 * 10개씩 5번이면 $0.45, 50개 한 번이면 $0.09(2026-12-02 실측: 50개·12개월 저장본 28KB, 제한 256KB).
 * 난이도·월별 수요는 호출당 $0.012 + 키워드당이고, 월별 수요는 저장본 크기 때문에 10개 묶음을 유지한다.
 */
export const METRIC_BATCH: Record<(typeof METRIC_OPERATIONS)[number], number> = { kw_difficulty: 10, kw_demand: 10, kw_ads: NEW_METRIC_KEYWORD_CAP };
/** 공급사 과금이 없는 작업 — 단가·예산 검사를 거치지 않고, 중단돼도 '과금 미확정'으로 묶지 않는다
 *  (네이버 검색량: 연결된 검색광고 계정의 키워드 도구, SEO 직접 확인: 우리 서버가 대상 사이트를 직접 요청 — lib/seo/direct). */
export const FREE_OPERATIONS = ["naver_volume", "seo_direct"];
export const isFreeOperation = (operation: string) => FREE_OPERATIONS.includes(operation);
export const isMetricOperation = (operation: string) => METRIC_OPERATIONS.some(v => v === operation);
export const monthSchema = z.strictObject({ year: z.number().int().min(2000).max(2200),
  month: z.number().int().min(1).max(12), volume: z.number().int().min(0).max(2147483647) });
export const difficultySchema = z.strictObject({ keyword: z.string().min(1).max(200), difficulty: z.number().int().min(0).max(100).nullable() });
export const adsSchema = z.strictObject({ keyword: z.string().min(1).max(200), cpc: z.number().finite().nonnegative().nullable(),
  adCompetition: z.enum(["LOW", "MEDIUM", "HIGH"]).nullable(), searchVolume: z.number().int().min(0).max(2147483647).nullable(),
  currency: z.string().min(1).max(10).nullable(), monthly: z.array(monthSchema).max(ADS_MONTHS_CAP) });
export const demandSchema = monthSchema.extend({ keyword: z.string().min(1).max(200), location: z.number().int().positive() });
export function metricInput(input: FrozenInput) {
  const market = MARKET_LOCATIONS[input.market];
  if (!market || input.location !== market.location_code || input.language !== market.language_code ||
      input.engine !== "google" || !input.keywords?.length || input.keywords.length > NEW_METRIC_KEYWORD_CAP ||
      input.keywordIds?.length !== input.keywords.length || new Set(input.keywordIds).size !== input.keywordIds.length ||
      new Set(input.keywords).size !== input.keywords.length || input.units !== input.keywords.length ||
      input.keywords.some(k => !k || k.length > 200 || k !== normalizeMetricKeyword(k))) throw new Error("invalid_metric_input");
  if (input.targetPeriod) {
    const p = input.targetPeriod;
    if (![p.fromYear,p.toYear].every(v=>Number.isInteger(v) && v>=2000 && v<=2200) ||
        ![p.fromMonth,p.toMonth].every(v=>Number.isInteger(v) && v>=1 && v<=12) ||
        p.toYear*12+p.toMonth < p.fromYear*12+p.fromMonth || p.toYear*12+p.toMonth-(p.fromYear*12+p.fromMonth)>=12)
      throw new Error("invalid_metric_period");
  }
  if (!Number.isInteger(input.batchIndex) || input.batchIndex! < 0) throw new Error("invalid_metric_batch");
  return { keywords: input.keywords, location_code: input.location, language_code: input.language };
}
export const normalizeMetricKeyword = (v: string) => v.normalize("NFKC").trim().toLowerCase();
export function metricUnits(operation: string, input: FrozenInput) {
  return isMetricOperation(operation) ? metricInput(input).keywords.length :
    operation === "onpage_crawl" ? 20 : operation === "onpage_instant" ? (input.paths ?? ["/"]).length : operation === "labs_ranked" ? 100 : 1;
}
