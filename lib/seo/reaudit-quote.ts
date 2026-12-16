// lib/seo/reaudit-quote.ts — 정기 재진단 도메인별 1회 예상 비용(minteq 설계 §3.5). 읽기 전용(DB 쓰기·외부 호출 없음).
// - 기준 진단: 정기 재진단 크론과 같은 규칙(reaudit.ts TEMPLATE_SCOPES·TEMPLATE_STATUSES, 최신 1건)의 frozenConfig.
// - 계획: reauditInput → plannedOperations(buildPlans와 공용, 부작용 없음) → 작업마다 estimate(검증된 단가, 예약 상한 기준).
//   estimate가 429(검증된 단가 없음·30일 경과)면 그 도메인은 cost_unknown — 과거 실측을 현재 가격으로 쓰지 않는다.
//   단가는 있는데 시장이 지원 목록에 없으면 실제 진단도 그 작업을 건너뛰므로(taskPlan skipped) 비용에 넣지 않고 excluded에 적는다.
// - 쿼리: 도메인·기준 진단·키워드·설정·사용자 각 1회(도메인 수와 무관). 도메인 최대 50개(넘으면 truncated).
import { prisma } from "@/lib/prisma";
import { PLAN_LIMITS, type PlanKey } from "@/lib/billing/limits";
import { marketSchema } from "@/lib/market/schema";
import { VisibilityError } from "@/lib/visibility/errors";
import type { Market } from "@/types/visibility";
import type { AuditScope, ReauditQuoteBasis, ReauditQuoteDTO, ReauditQuoteDomainDTO } from "@/types/seo";
import { isFreeOperation } from "./adapters/metric-contract";
import { estimate, supported } from "./budget";
import { normalizedKeyword } from "./keywords";
import { auditEngines, effectiveUnits, plannedOperations, type PlannedOperation, type RunInput } from "./plan";
import { reauditInput, TEMPLATE_SCOPES, TEMPLATE_STATUSES } from "./reaudit";
import { isReauditOn } from "./reaudit-days";

export const QUOTE_DOMAIN_LIMIT = 50;
export const DISCOVERY_EXCLUDED = "키워드 발견 후 예약되는 네이버 검색량·자동 순위는 발견 결과에 따라 달라져 포함하지 않았습니다";
const COST_UNKNOWN = "검증된 단가가 없거나 확인한 지 30일이 지나 비용을 산정하지 않았습니다";

type OpsQuote = { estimateKrw: number | null; basis: ReauditQuoteBasis[]; excluded: string[]; unknownReason: string | null };

/** 계획 작업 → 금액(순수, env 단가만 읽음). 단가 미확인이 하나라도 있으면 금액 null(부분 금액을 합계처럼 보이지 않게). */
export function quoteOperations(ops: readonly PlannedOperation[], market: string): OpsQuote {
  const basis = new Map<string, ReauditQuoteBasis>();
  const excluded = new Set<string>();
  for (const op of ops) {
    if (isFreeOperation(op.operation)) continue;
    const units = effectiveUnits(op.operation, op.input, op.units);
    let krw: number;
    try {
      krw = estimate(op.operation, units);
    } catch (e) {
      if (e instanceof VisibilityError && e.status === 429) return { estimateKrw: null, basis: [], excluded: [], unknownReason: COST_UNKNOWN };
      throw e;
    }
    if (!supported(op.operation, market)) { excluded.add(`지원이 확인되지 않은 작업(${op.operation})은 실행되지 않아 포함하지 않았습니다`); continue; }
    const row = basis.get(op.operation) ?? { operation: op.operation, units: 0, krw: 0 };
    row.units += units;
    row.krw += krw; // 작업마다 올림한 예약 금액을 그대로 더한다(실제 진단 예약과 같은 합)
    basis.set(op.operation, row);
  }
  const rows = [...basis.values()];
  return { estimateKrw: rows.reduce((n, r) => n + r.krw, 0), basis: rows, excluded: [...excluded], unknownReason: null };
}

export type DomainRow = { id: string; url: string; market: string };
export type BaseRow = { id: string; domainId: string; scope: string; frozenConfig: unknown };

export type ReauditPlan =
  | { ok: true; input: RunInput; scope: AuditScope; market: Market; ops: PlannedOperation[] }
  | { ok: false; reason: string };

/** 기준 진단 설정으로 다시 돌릴 계획(순수 — 견적과 실행 보드 seo_reaudit 공용). aliveKeywords = 이 도메인에 아직 있는 키워드 id → 정규화 키워드.
 *  technicalOnly(실행 보드): 전체 진단을 기술 진단으로 좁힌다 — 보드 항목은 기술 점검이고, 키워드 발견 뒤 예약되는 유료 작업(검색량·자동 순위)이
 *  없어야 승인한 견적이 실제 상한이 된다(codex 12-16 HIGH). 키워드 입력은 버린다. */
export function reauditPlan(domain: DomainRow, base: BaseRow, aliveKeywords: ReadonlyMap<string, string>, day: string, opts: { technicalOnly?: boolean } = {}): ReauditPlan {
  const market = marketSchema.safeParse(domain.market);
  if (!market.success) return { ok: false, reason: "도메인 시장 설정을 확인할 수 없습니다" };
  const input = reauditInput(domain.id, base.frozenConfig, day);
  const narrowed = opts.technicalOnly === true;
  if (narrowed) {
    if (base.scope !== "full" && base.scope !== "technical") return { ok: false, reason: "기술 진단 기록이 없어 기술 재진단을 만들 수 없습니다" };
    delete input.keywordIds; delete input.keywords; delete input.engines;
  }
  let keywordCount = 0;
  if (input.keywordIds) {
    const kept = input.keywordIds.filter((id) => aliveKeywords.has(id));
    // 크론도 고른 키워드가 모두 지워진 도메인은 건너뛴다(reaudit.ts keywords_gone) — 빼고 돌리면 자동 순위(다른 유료 동작)로 바뀐다.
    if (kept.length === 0) return { ok: false, reason: "고른 순위 키워드가 모두 삭제돼 같은 설정으로 다시 진단할 수 없습니다" };
    input.keywordIds = kept;
    keywordCount = new Set(kept.map((id) => aliveKeywords.get(id))).size; // rankPlans와 같은 정규화 중복 제거
  }
  const scope = (narrowed ? "technical" : base.scope) as AuditScope;
  const technical = scope === "full" || scope === "technical";
  const ops = plannedOperations({
    host: domain.url, market: market.data, scope,
    mode: technical ? (input.mode ?? "instant") : undefined,
    paths: input.paths ? [...new Set(input.paths)].sort() : undefined,
    keywords: input.keywords, engines: auditEngines(market.data, input.engines),
  }, keywordCount);
  return { ok: true, input, scope, market: market.data, ops };
}

/** 도메인 1개 견적(순수). */
export function quoteDomain(domain: DomainRow, base: BaseRow | null, aliveKeywords: ReadonlyMap<string, string>, day: string): ReauditQuoteDomainDTO {
  const out = (status: ReauditQuoteDomainDTO["status"], q: Partial<OpsQuote> = {}): ReauditQuoteDomainDTO => ({
    domainId: domain.id, host: domain.url, baseAuditId: base?.id ?? null, status,
    estimateKrw: q.estimateKrw ?? null, basis: q.basis ?? [], excluded: q.excluded ?? [], unknownReason: q.unknownReason ?? null,
  });
  if (!base) return out("no_base_audit");
  const plan = reauditPlan(domain, base, aliveKeywords, day);
  if (!plan.ok) return out("cost_unknown", { unknownReason: plan.reason });
  const q = quoteOperations(plan.ops, plan.market);
  if (plan.scope === "full" || plan.scope === "research") q.excluded = [DISCOVERY_EXCLUDED, ...q.excluded];
  return out(q.estimateKrw === null ? "cost_unknown" : "ok", q);
}

/** 합계(순수): 금액은 ok 도메인만 더한다. complete = 도메인이 있고 전부 ok이며 잘리지 않았을 때만. */
export function quoteTotal(domains: readonly ReauditQuoteDomainDTO[], truncated: boolean): ReauditQuoteDTO["total"] {
  const ok = domains.filter((d) => d.status === "ok" && d.estimateKrw !== null);
  const complete = domains.length > 0 && ok.length === domains.length && !truncated;
  return {
    estimateKrw: ok.length ? ok.reduce((n, d) => n + (d.estimateKrw as number), 0) : null,
    complete,
    note: complete
      ? "검증된 단가의 예약 상한으로 계산한 1회 예상 비용입니다. 실제 비용은 공급사 사용량으로 정산됩니다."
      : "합계에 포함되지 않은 도메인이 있습니다(도메인별 상태 참고).",
  };
}

export async function quoteReaudit(ownerId: string, now: Date = new Date()): Promise<ReauditQuoteDTO> {
  const [user, settings, rows] = await Promise.all([
    prisma.user.findUnique({ where: { id: ownerId }, select: { plan: true } }),
    prisma.setting.findUnique({ where: { ownerId }, select: { seoReauditDays: true, budgetMonthly: true } }),
    prisma.domain.findMany({ where: { ownerId }, select: { id: true, url: true, market: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: QUOTE_DOMAIN_LIMIT + 1 }),
  ]);
  const truncated = rows.length > QUOTE_DOMAIN_LIMIT;
  const domains = rows.slice(0, QUOTE_DOMAIN_LIMIT);
  const ids = domains.map((d) => d.id);
  const bases = ids.length ? await prisma.seoAudit.findMany({
    where: { domainId: { in: ids }, domain: { ownerId }, scope: { in: TEMPLATE_SCOPES }, status: { in: TEMPLATE_STATUSES } },
    distinct: ["domainId"], orderBy: [{ domainId: "asc" }, { createdAt: "desc" }],
    select: { id: true, domainId: true, scope: true, frozenConfig: true },
  }) : [];
  const keywordIds = [...new Set(bases.flatMap((b) => reauditInput(b.domainId, b.frozenConfig, "-").keywordIds ?? []))];
  const keywords = keywordIds.length ? await prisma.seoKeyword.findMany({
    where: { id: { in: keywordIds }, domainId: { in: ids }, domain: { ownerId } }, select: { id: true, domainId: true, keyword: true },
  }) : [];
  const alive = new Map<string, Map<string, string>>();
  for (const k of keywords) {
    if (!alive.has(k.domainId)) alive.set(k.domainId, new Map());
    alive.get(k.domainId)!.set(k.id, normalizedKeyword(k.keyword));
  }
  const byDomain = new Map(bases.map((b) => [b.domainId, b]));
  const day = now.toISOString().slice(0, 10);
  const quoted = domains.map((d) => quoteDomain(d, byDomain.get(d.id) ?? null, alive.get(d.id) ?? new Map(), day));
  const plan: PlanKey = user && user.plan in PLAN_LIMITS ? (user.plan as PlanKey) : "free";
  const limits = PLAN_LIMITS[plan];
  return {
    quotedAt: now.toISOString(),
    days: isReauditOn(settings?.seoReauditDays) ? (settings!.seoReauditDays as 7 | 14 | 30) : null,
    planLimits: { seoAuditsPerMonth: limits.seoAuditsPerMonth, monthlyBudgetKrw: Math.min(settings?.budgetMonthly ?? 0, limits.costLimitKrw) },
    domains: quoted,
    total: quoteTotal(quoted, truncated),
    truncated,
  };
}
