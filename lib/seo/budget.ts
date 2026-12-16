import type { Prisma } from "@prisma/client";
import { PLAN_LIMITS, type PlanKey } from "@/lib/billing/limits";
import { monthStartKst, pendingReservedKrw } from "@/lib/visibility/budget";
import { settleUncertainReservations } from "@/lib/visibility/uncertain-settle";
import { VisibilityError } from "@/lib/visibility/http";
import { usdToKrw } from "@/lib/external/dataforseo";
// Deployment supplies a reviewed per-operation USD ceiling and supported markets.
// No guessed prices: missing/unverified ceilings disable new paid submissions.
// 단가 = 호출당 고정(usdPerTask, 선택) + 단위당(usdPerUnit). 공급사가 호출당 고정으로 받는 작업(광고 지표 $0.09/호출 — 키워드 수 무관,
// 난이도·월별 수요 $0.012/호출 + $0.00012/키워드, 2026-12-02 실측)을 단위당으로만 적으면 예약금이 실제의 최대 11배로 잡힌다.
export function estimate(operation: string, units = 1): number {
  try {
    if (!Number.isSafeInteger(units) || units < 1) throw new Error();
    const config = JSON.parse(process.env.SEO_VERIFIED_PRICING_JSON ?? "{}");
    const price = config[operation];
    // 항목이 아예 없을 때만 0이다. null(NaN·Infinity를 JSON으로 만든 결과 포함)은 고정비를 조용히 지우지 않게 거절한다.
    const perTask = price?.usdPerTask === undefined ? 0 : price.usdPerTask;
    if (
      !price ||
      typeof price.usdPerUnit !== "number" ||
      !Number.isFinite(price.usdPerUnit) ||
      typeof perTask !== "number" ||
      !Number.isFinite(perTask) ||
      price.usdPerUnit < 0 ||
      perTask < 0 ||
      // 호출당 금액이 없으면 예전처럼 단위당 금액이 양수여야 한다. 둘 다 0인 설정은 '무료'가 아니라 잘못된 설정이다.
      (perTask === 0 && price.usdPerUnit <= 0) ||
      !Number.isFinite(Date.parse(price.verifiedAt)) ||
      Date.now() - Date.parse(price.verifiedAt) > 30 * 86400000 ||
      Date.parse(price.verifiedAt) > Date.now()
    )
      throw new Error();
    const total = Math.ceil(usdToKrw(perTask + price.usdPerUnit * units) * 1.25);
    if (!Number.isFinite(total) || total <= 0) throw new Error();
    return total;
  } catch {
    throw new VisibilityError(
      "rate_limited",
      "검증된 비용 상한이 없어 실행을 보류했습니다.",
      429,
    );
  }
}
export function supported(operation: string, market: string) {
  if (operation === "naver_volume") return market === "ko-KR";
  if (operation === "seo_direct") return true; // 무료 직접 확인 — 공급사 단가·시장 지원과 무관
  try {
    const c = JSON.parse(process.env.SEO_VERIFIED_PRICING_JSON ?? "{}");
    return (
      Array.isArray(c[operation]?.markets) &&
      c[operation].markets.includes(market)
    );
  } catch {
    return false;
  }
}
export async function checkSeoBudget(
  tx: Prisma.TransactionClient,
  ownerId: string,
  plan: PlanKey,
  extra = 0,
) {
  try {
    // 미확정 예약금을 원장으로 옮긴 뒤 지출을 읽는다(같은 금액이 지출·예약 어디에도 빠지지 않게).
    await settleUncertainReservations(tx, ownerId);
    const [settings, total, pending] = await Promise.all([
      tx.setting.findUnique({
        where: { ownerId },
        select: { budgetMonthly: true },
      }),
      tx.costLedger.aggregate({
        where: { ownerId, occurredAt: { gte: monthStartKst() } },
        _sum: { krw: true },
      }),
      pendingReservedKrw(tx, ownerId),
    ]);
    const spend = total._sum.krw ?? 0;
    if (
      ![spend, pending, extra, settings?.budgetMonthly].every(
        (v) => typeof v === "number" && Number.isFinite(v) && v >= 0,
      )
    )
      throw new Error("invalid_budget");
    if (spend >= PLAN_LIMITS[plan].costLimitKrw)
      throw new VisibilityError(
        "plan_limit",
        "월 비용 한도를 초과했습니다.",
        403,
      );
    if (
      !settings ||
      spend + pending + extra >
        Math.min(settings.budgetMonthly, PLAN_LIMITS[plan].costLimitKrw)
    )
      throw new VisibilityError(
        "rate_limited",
        "진단에 필요한 예산이 부족합니다.",
        429,
      );
  } catch (e) {
    if (e instanceof VisibilityError) throw e;
    throw new VisibilityError(
      "rate_limited",
      "비용 확인에 실패하여 실행을 보류했습니다.",
      429,
    );
  }
}
