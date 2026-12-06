import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { processAudit } from "./audit";
import { ABANDONED_AUDIT_MS, abandonedAuditTasks } from "./reservations";
import { FREE_OPERATIONS } from "./adapters/metric-contract";
import { settleUncertainForAllOwners } from "@/lib/visibility/uncertain-sweep";

const ACTIVE = ["pending", "claimed", "submitted"] as const;
const SETTLED = ["completed", "partial", "failed", "skipped", "uncertain"] as const;
// maxDuration(300s) 아래 30s 여유를 남기는 배치 종료 천장.
const HARD_CEILING_MS = 270_000;
// 한 패스 최악 소요(2건 polling ~45s + 건당 결과저장 ~20s 직렬화)의 보수적 여유.
// ⚠️ 절대 보장은 아니다(하위 호출에 deadline 미전파) — 초과 시 Vercel이 종료하나 각 태스크는
//    트랜잭션 커밋돼 유실 없고, 미마감 감사는 다음 실행이 복구한다.
const PASS_BUDGET_MS = 90_000;
// 한 번에 살펴볼 진행 중 감사 상한(정렬 전). 이보다 많아지면 생성 순 앞쪽만 회전한다.
const CANDIDATE_CAP = 200;

/**
 * 6-9: 생성 순(createdAt)으로 limit 개만 고르면, 벤더가 오래 끝내지 않는 앞쪽 감사가 매번 자리를 차지해
 * 뒤 감사 수거가 밀렸다. 작업이 가장 오래전에 처리된 감사부터 고른다 — 처리하면 작업 updatedAt 이
 * 갱신돼 다음 실행에서 뒤로 간다(회전). 작업이 하나도 없는 감사는 맨 앞.
 */
export function pickRotation<T extends { createdAt: Date; tasks: { updatedAt: Date }[] }>(rows: T[], limit: number): T[] {
  const key = (r: T) => r.tasks[0]?.updatedAt.getTime() ?? Number.NEGATIVE_INFINITY;
  return [...rows].sort((a, b) => key(a) - key(b) || a.createdAt.getTime() - b.createdAt.getTime()).slice(0, limit);
}

/** 이미 제출돼(vendorTaskId 존재) 과금 없이 수거 가능한, 리스 만료된 태스크 수. */
function collectableCount(auditId: string) {
  return prisma.seoTask.count({
    where: {
      auditId,
      status: { in: [...ACTIVE] },
      AND: [{ OR: [{ vendorTaskId: { not: null } }, { resultCheckpoint: { not: Prisma.DbNull } }, { operation: { in: FREE_OPERATIONS } }] }],
      OR: [{ leaseUntil: null }, { leaseUntil: { lte: new Date() } }],
    },
  });
}

/** 활성(미종결) 태스크 수 — 0이면 마감(synthesize)만 남은 상태. */
function activeCount(auditId: string) {
  return prisma.seoTask.count({
    where: { auditId, status: { in: [...ACTIVE] } },
  });
}

/** 종결된 태스크 수 — 패스 간 수거 진행 여부 판정용. */
function settledCount(auditId: string) {
  return prisma.seoTask.count({
    where: { auditId, status: { in: [...SETTLED] } },
  });
}

/**
 * 진행 중(pending)인 감사의 **이미 제출된** DataForSEO 태스크 결과만 배치 수거한다.
 * 온디맨드 resume과 동일한 processAudit(collectOnly)을 재사용 → 2건 동시·소유자락·예산가드 그대로.
 *
 * - collectOnly: vendorTaskId 또는 checkpoint가 있는 태스크만 claim → task_get 수거는 추가 과금 0원.
 *   미제출 태스크를 실행하거나 자동순위를 생성하지 않는다(의도치 않은 과금 차단).
 * - 모든 태스크가 종결됐는데 status만 pending인 감사(마감 트랜잭션 실패 등 고아 상태)는
 *   candidate 0으로 processAudit→synthesize가 상태를 마감시킨다.
 *
 * 감사 선택은 pickRotation(가장 오래 손대지 않은 감사부터)이라 오래 안 끝나는 감사가 자리를 독점하지 않는다.
 * ⚠️ 한계: 진행 중 감사가 CANDIDATE_CAP(200)을 넘으면 생성 순 앞쪽 200개 안에서만 회전한다.
 */
export async function resumeBatch(input: { limit: number; passes: number }) {
  const start = Date.now();
  const deadline = start + HARD_CEILING_MS;
  // 과금 여부 모르는 예약금을 원장으로 확정(무과금 DB 작업) — 매달 예산 영구 점유 방지.
  const uncertain = await settleUncertainForAllOwners();
  const eligibleTask: Prisma.SeoTaskWhereInput = {
    status: { in: [...ACTIVE] },
    AND: [{ OR: [{ vendorTaskId: { not: null } }, { resultCheckpoint: { not: Prisma.DbNull } }, { operation: { in: FREE_OPERATIONS } }] }],
    OR: [{ leaseUntil: null }, { leaseUntil: { lte: new Date() } }],
  };
  const audits = await prisma.seoAudit.findMany({
    where: {
      status: "pending",
      OR: [
        // Release stale untouched reservations even when no vendor result can be collected.
        { createdAt: { lte: new Date(start - ABANDONED_AUDIT_MS) },
          tasks: abandonedAuditTasks(new Date(start - ABANDONED_AUDIT_MS)) },
        // Discovery finished but reservation scheduling was interrupted. No paid POST in cron.
        { AND: [
          { frozenConfig: { path: ["metricScheduling"], equals: "waiting" } },
          { tasks: { none: { operation: { in: ["labs_ranked", "keywords_for_site"] }, status: { in: [...ACTIVE] } } } },
        ] },
        // 수거할 제출 태스크가 있는 감사.
        { tasks: { some: eligibleTask } },
        // 활성 태스크가 전혀 없어 마감(synthesize)만 남은 고아 감사.
        // ⚠️ autoRankings=true는 synthesize가 pending을 유지하므로 제외(기아 방지).
        //    자동순위 예약은 과금을 수반하는 온디맨드 resume 소관.
        {
          AND: [
            { tasks: { none: { status: { in: [...ACTIVE] } } } },
            { NOT: { frozenConfig: { path: ["autoRankings"], equals: true } } },
          ],
        },
      ],
    },
    select: {
      id: true, frozenConfig: true, createdAt: true, domain: { select: { ownerId: true } },
      // 회전 기준: 이 감사의 작업이 마지막으로 처리된 시각(claim·수거·마감마다 updatedAt 이 갱신된다).
      // 활성 작업 중 최솟값을 쓰면 크론이 손대지 않는 미제출 유료 작업이 늘 최솟값이라 같은 감사가 계속 앞자리였다(codex 12-06 MED).
      tasks: { select: { updatedAt: true }, orderBy: { updatedAt: "desc" }, take: 1 },
    },
    orderBy: { createdAt: "asc" },
    take: CANDIDATE_CAP,
  }).then((rows) => pickRotation(rows, input.limit));

  const processed: {
    auditId: string;
    passes: number;
    collected: number;
    error: boolean;
  }[] = [];

  for (const audit of audits) {
    if (Date.now() + PASS_BUDGET_MS >= deadline) break;
    const ownerId = audit.domain.ownerId;
    let passes = 0;
    let error = false;
    const before = await settledCount(audit.id);
    let settled = before;

    // 활성 태스크가 없으면 수거할 게 없고 상태만 pending → 한 번 돌려 synthesize로 마감.
    if ((await activeCount(audit.id)) === 0) {
      try {
        await processAudit(ownerId, audit.id, { collectOnly: true });
        passes = 1;
      } catch {
        error = true;
      }
      processed.push({ auditId: audit.id, passes, collected: 0, error });
      continue;
    }

    while (passes < input.passes && Date.now() + PASS_BUDGET_MS < deadline) {
      if ((await collectableCount(audit.id)) === 0) {
        // Expire stale reservations or advance waiting state without never-submitted POSTs.
        if (passes === 0) {
          try { await processAudit(ownerId, audit.id, { collectOnly: true }); passes++; }
          catch { error = true; }
        }
        break;
      }
      try {
        await processAudit(ownerId, audit.id, { collectOnly: true });
      } catch {
        // 한 감사의 실패가 배치 전체를 막지 않도록 격리한다.
        error = true;
        break;
      }
      passes += 1;
      // 이번 패스에 수거(종결)가 늘지 않았다면 남은 건 벤더 대기분 → 다음 실행으로 넘긴다.
      const now = await settledCount(audit.id);
      if (now <= settled) break;
      settled = now;
    }
    processed.push({ auditId: audit.id, passes, collected: settled - before, error });
  }

  return { scanned: audits.length, processed, uncertain, durationMs: Date.now() - start };
}
