import { z } from "zod";
import { marketSchema, engineSchema } from "@/lib/market/schema";
import { MARKET_ENGINES } from "@/lib/market/constants";
import { performancePeriod } from "@/lib/marketing-performance/period";
import { kstDate } from "@/lib/ads/alerts";
import { idSchema } from "./visibility";

// 2000년 이전(0000·0001년 등)은 DB 시각 변환에서 500이 나므로 입력 단계에서 400으로 거른다(갭 G2)
const date = z.string().refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= "2000-01-01" && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v);
const common = { market: marketSchema.default("ko-KR"), queryId: idSchema.optional(), domainId: idSchema.optional(), engine: engineSchema.optional() };
const valid = (v: { market: z.infer<typeof marketSchema>; engine?: z.infer<typeof engineSchema>; from?: string; to?: string }) => {
  if (v.engine && !MARKET_ENGINES[v.market].includes(v.engine)) return false;
  if (!!v.from !== !!v.to) return false;
  if (!v.from || !v.to) return true;
  return v.from <= v.to && v.to <= kstDate(new Date()) && Date.parse(v.to) - Date.parse(v.from) < 366 * 86400000;
};
export const overviewSchema = z.strictObject({ ...common, from: date.optional(), to: date.optional() }).refine(valid).transform((v) => {
  const defaults = performancePeriod(30).current;
  return { ...v, from: v.from ?? defaults.from, to: v.to ?? defaults.to };
});
export const citationListSchema = z.strictObject({ ...common, market: marketSchema, from: date, to: date, cursor: z.string().min(1).max(1000).optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }).refine(valid);
