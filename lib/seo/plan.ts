import { isFreeOperation, isMetricOperation, metricUnits } from "./adapters/metric-contract";
import { reclaimKeywordRoom } from "./keyword-reclaim";
import { PLAN_LIMITS, type PlanKey } from "@/lib/billing/limits";
import type { Prisma } from "@prisma/client";
import { notFound, VisibilityError } from "@/lib/visibility/http";
import { estimate, supported } from "./budget";
import type { FrozenInput } from "./adapters/types";
import type { SeoEngine, AuditScope } from "@/types/seo";
import { normalizedKeyword } from "./keywords";
import type { Market } from "@/types/visibility";
export interface RunInput {
  domainId: string;
  runKey: string;
  mode?: "instant" | "crawl";
  paths?: string[];
  engines?: SeoEngine[];
  keywordIds?: string[];
  keywords?: string[];
  /** 6-5: 정기 재진단 크론이 만든 진단. 이 표시가 있는 진단만 크론이 유료 제출을 이어 간다(사용자 진단은 화면에서만). */
  trigger?: "schedule";
}
export interface Config extends RunInput {
  host: string;
  market: Market;
  scope: AuditScope;
  engines: SeoEngine[];
  requestedPages: number | null;
  autoRankings: boolean;
  metricScheduling?: "waiting" | "scheduled" | "expired";
  /** 무료 직접 확인(seo_direct) 예약 상태 — 기술 진단(full·technical)만. 없으면 과거 진단(직접 확인 없음). lib/seo/direct/schedule.ts */
  directCheck?: "waiting" | "scheduled" | "expired";
  autoRankingsState?: "waiting" | "scheduled" | "skipped" | "expired";
}
export interface TaskPlan {
  operation: string;
  itemKey: string;
  frozenInput: FrozenInput;
  reservedKrw: number;
  status: string;
  failReason?: string;
}
/** TaskPlan → SeoTask.create 입력. frozenInput 직렬화 캐스팅만 담당. */
export function taskData(t: TaskPlan, ownerId: string, runKey: string) {
  return {
    ...t,
    ownerId,
    runKey,
    frozenInput: t.frozenInput as unknown as Prisma.InputJsonValue,
  };
}
/** 진단 엔진 기본값(runAudit·견적 공용): 지정이 없으면 한국 시장은 구글·네이버, 그 밖은 구글. 정렬해 해시·비교가 안정적이게 한다. */
export function auditEngines(market: Market, engines?: SeoEngine[]): SeoEngine[] {
  return [...(engines ?? (market === "ko-KR" ? (["google", "naver"] as const) : (["google"] as const)))].sort();
}
/** 작업이 실제로 예약할 단위 수(지표 작업은 입력 키워드 수 기준 — metric-contract). taskPlan·견적 공용. */
export function effectiveUnits(operation: string, input: FrozenInput, units = 1): number {
  return isMetricOperation(operation) ? metricUnits(operation, input) : units;
}
export interface PlannedOperation {
  operation: string;
  itemKey: string;
  input: FrozenInput;
  units: number;
}
type PlanShape = Pick<Config, "host" | "market" | "scope" | "mode" | "paths" | "keywords" | "engines">;
/**
 * 부작용 없는 작업 계획(minteq 설계 §1.2 — buildPlans와 재진단 견적 reaudit-quote.ts가 함께 쓴다). DB를 읽거나 쓰지 않는다.
 * keywordCount = 고른 순위 키워드 수(정규화 중복 제거 후). 순위 작업은 키워드 × 엔진마다 1개이며 itemKey·keyword는 견적용 자리표시자다 —
 * 실제 순위 작업은 키워드 행을 확인·예약하는 rankPlans가 만든다(buildPlans는 keywordCount 0으로 부른다).
 * 키워드 발견 뒤 예약되는 네이버 검색량·자동 순위는 발견 결과에 따라 달라 여기 포함하지 않는다.
 */
export function plannedOperations(config: PlanShape, keywordCount: number): PlannedOperation[] {
  const input = { host: config.host, market: config.market };
  const ops: PlannedOperation[] = [];
  if (config.scope === "full" || config.scope === "technical") {
    if (config.mode === "crawl") ops.push({ operation: "onpage_crawl", itemKey: "-", input, units: 20 });
    else {
      const paths = config.paths ?? ["/"];
      ops.push({ operation: "onpage_instant", itemKey: "-", input: { ...input, paths }, units: paths.length });
    }
  }
  if (config.scope === "full" || config.scope === "research") {
    ops.push(
      { operation: "labs_ranked", itemKey: "-", input, units: 100 },
      { operation: "keywords_for_site", itemKey: "-", input: { ...input, keywords: config.keywords }, units: 1 },
    );
    // 네이버 검색량은 키워드 발견이 끝난 뒤 예약한다(lib/seo/metric-scheduling.ts) — 발견한 키워드가 조회 대상이라서.
  }
  for (let i = 0; i < Math.max(0, Math.floor(keywordCount)); i++)
    for (const engine of config.engines)
      ops.push({ operation: `serp_${engine}`, itemKey: `#${i}:${engine}`, input: { ...input, engine }, units: 1 });
  return ops;
}
export function taskPlan(
  operation: string,
  itemKey: string,
  input: FrozenInput,
  units = 1,
): TaskPlan {
  units = effectiveUnits(operation, input, units);
  if (!supported(operation, input.market))
    return {
      operation,
      itemKey,
      frozenInput: input,
      reservedKrw: 0,
      status: "skipped",
      failReason: "지원이 확인되지 않은 작업입니다.",
    };
  return {
    operation,
    itemKey,
    frozenInput: input,
    reservedKrw: isFreeOperation(operation) ? 0 : estimate(operation, units),
    status: "pending",
  };
}
export async function rankPlans(
  tx: Prisma.TransactionClient,
  ownerId: string,
  config: Config,
  plan: PlanKey,
  automatic = false,
): Promise<TaskPlan[]> {
  const selected = config.keywordIds?.length
    ? await tx.seoKeyword.findMany({
        where: {
          id: { in: config.keywordIds },
          domainId: config.domainId,
          market: config.market,
          domain: { ownerId },
        },
        select: { id: true, keyword: true },
      })
    : [];
  if (selected.length !== (config.keywordIds?.length ?? 0)) notFound();
  if (selected.length * config.engines.length > 10)
    throw new VisibilityError(
      "bad_request",
      "키워드·엔진 조합은 최대 10개입니다.",
      400,
    );
  const unique = [
    ...new Map(selected.map((k) => [normalizedKeyword(k.keyword), k])).values(),
  ];
  const tasks = unique.flatMap((k) =>
    config.engines.map((engine) =>
      taskPlan(`serp_${engine}`, `${k.id}:${engine}`, {
        host: config.host,
        market: config.market,
        engine,
        keyword: k.keyword,
      }),
    ),
  );
  if (!tasks.length) return tasks;
  const [count, existing] = await Promise.all([
    tx.seoKeyword.count({ where: { domainId: config.domainId } }),
    tx.seoKeyword.findMany({
      where: {
        domainId: config.domainId,
        market: config.market,
        engine: { in: config.engines },
        normalizedKeyword: {
          in: unique.map((k) => normalizedKeyword(k.keyword)),
        },
      },
      select: { id: true, engine: true, normalizedKeyword: true },
    }),
  ]);
  const known = new Set(
    existing.map((k) => `${k.engine}:${k.normalizedKeyword}`),
  );
  for (const task of tasks) {
    const existingRow = existing.find(
      (k) =>
        k.engine === task.frozenInput.engine &&
        k.normalizedKeyword === normalizedKeyword(task.frozenInput.keyword!),
    );
    if (existingRow) task.frozenInput.reservedKeywordId = existingRow.id;
  }
  const free = PLAN_LIMITS[plan].seoKeywordsPerDomain - count;
  let room = Math.max(0, free);
  const missing = tasks.filter(
    (t) =>
      t.status === "pending" &&
      !known.has(
        `${t.frozenInput.engine}:${normalizedKeyword(t.frozenInput.keyword!)}`,
      ),
  );
  // 6-8: 한도가 모자라면 발견 관측치를 정리해 자리를 만든다(고른 키워드·이미 있는 행은 지키기).
  if (missing.length > free)
    room = Math.max(0, free + await reclaimKeywordRoom(tx, {
      domainId: config.domainId,
      need: missing.length - free,
      keepIds: [...selected.map((k) => k.id), ...existing.map((k) => k.id)],
    }));
  if (!automatic && missing.length > room)
    throw new VisibilityError(
      "rate_limited",
      "키워드 한도를 초과했습니다.",
      429,
    );
  for (const task of missing) {
    if (room <= 0) {
      task.status = "failed";
      task.reservedKrw = 0;
      task.failReason = "키워드 한도로 순위 수집을 보류했습니다.";
      continue;
    }
    const input = task.frozenInput;
    // Reserve the engine-specific keyword row before discovery can consume its capacity.
    const reserved = await tx.seoKeyword.create({
      data: {
        domainId: config.domainId,
        reservationOnly: true,
        market: config.market,
        engine: input.engine!,
        keyword: input.keyword!,
        normalizedKeyword: normalizedKeyword(input.keyword!),
      },
      select: { id: true },
    });
    task.frozenInput.reservedKeywordId = reserved.id;
    room--;
  }
  return tasks;
}
export async function buildPlans(
  tx: Prisma.TransactionClient,
  ownerId: string,
  config: Config,
  plan: PlanKey,
) {
  const tasks: TaskPlan[] = plannedOperations(config, 0).map((o) =>
    taskPlan(o.operation, o.itemKey, o.input, o.units),
  );
  tasks.push(...(await rankPlans(tx, ownerId, config, plan)));
  return tasks;
}
