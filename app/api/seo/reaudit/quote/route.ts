// app/api/seo/reaudit/quote/route.ts — 정기 재진단 도메인별 1회 예상 비용(GET, 읽기 전용, minteq 설계 §3.5). 소유자 본인 도메인만.
// 호출부: app/(dashboard)/seo-audit/hooks/use-reaudit-quote.ts(api.ts getReauditQuote).
import { authenticated, jsonOk, queryParams } from "@/lib/visibility/http";
import { quoteReaudit } from "@/lib/seo/reaudit-quote";
import { z } from "zod";

const noParams = z.strictObject({});
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return authenticated(async (ownerId) => {
    noParams.parse(queryParams(request));
    return jsonOk(await quoteReaudit(ownerId));
  }, request);
}
