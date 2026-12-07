import { metricUnits, isMetricOperation } from "./adapters/metric-contract";
import { writeMetricCheckpoint } from "./metric-writer";
import { Prisma, type SeoTask } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { lockOwner } from "@/lib/visibility/queries";
import { checkSeoFeature } from "@/lib/billing/limits";
import { trackCost } from "@/lib/cost/tracker";
import { VisibilityError } from "@/lib/visibility/http";
import { checkSeoBudget, estimate, supported } from "./budget";
import { isFreeOperation } from "./adapters/metric-contract";
import { isReauditOn } from "./reaudit-days";
import { hasCollectionIssue } from "./adapters/metric-response";
import {
  checkpointSchema,
  type Checkpoint,
  type FrozenInput,
} from "./adapters/types";
import { writeKeywords, normalizedKeyword } from "./keywords";
import { saveRankings } from "./rankings";
import { releaseKeywordReservations } from "./reservations";
export const LEASE_MS = 5 * 60000;
export async function claimTask(ownerId: string, id: string) {
  return (await claimTasks(ownerId, [id]))[0] ?? null;
}
/** All claims commit together; validation failure cannot strand an earlier claim. */
export async function claimTasks(ownerId: string, ids: string[]) {
  return prisma.$transaction(async (tx) => {
    const plan = await lockOwner(tx, ownerId);
    const claims: SeoTask[] = [];
    for (const id of ids) {
      const claim = await claimInTransaction(tx, ownerId, id, plan);
      if (claim) claims.push(claim);
    }
    return claims;
  });
}
/** 예약(정기 재진단) 진단인데 소유자가 지금 주기를 꺼 두었는가 — 소유자 잠금 안에서만 부른다. */
async function scheduledButDisabled(tx: Prisma.TransactionClient, ownerId: string, frozenConfig: unknown): Promise<boolean> {
  const trigger = (frozenConfig as { trigger?: unknown } | null | undefined)?.trigger;
  if (trigger !== "schedule") return false;
  const setting = await tx.setting.findUnique({ where: { ownerId }, select: { seoReauditDays: true } });
  return !isReauditOn(setting?.seoReauditDays);
}
async function claimInTransaction(
  tx: Prisma.TransactionClient,
  ownerId: string,
  id: string,
  plan: import("@/lib/billing/limits").PlanKey,
) {
  const task = await tx.seoTask.findFirst({
    where: { id, ownerId, audit: { domain: { ownerId } } },
    include: { audit: { select: { frozenConfig: true } } }, // 6-5 예약 표시(trigger) — 같은 조회로 읽는다
  });
  if (
    !task ||
    ["completed", "partial", "skipped", "failed", "uncertain"].includes(
      task.status,
    ) ||
    (task.leaseUntil && task.leaseUntil.getTime() > Date.now())
  )
    return null;
  const input = task.frozenInput as unknown as FrozenInput;
  // 6-5 정기 재진단을 끈 소유자의 '아직 보내지 않은' 예약 진단 작업은 여기서 닫는다 — 유료 제출의 유일한 관문(소유자 잠금 안)이라
  // 목록이 오래됐거나 확인과 처리 사이에 꺼져도 끈 뒤에는 새 유료 제출이 없다(codex HIGH 반복 → 설계 재정비). 보낸 작업은 그대로 수거한다.
  if (!task.vendorTaskId && !task.resultCheckpoint && (await scheduledButDisabled(tx, ownerId, task.audit?.frozenConfig))) {
    await tx.seoTask.updateMany({
      where: { id, ownerId, claimVersion: task.claimVersion, status: task.status },
      data: { status: "skipped", failReason: "정기 재진단을 꺼서 보내지 않았습니다.", reservedKrw: 0, leaseUntil: null, claimVersion: { increment: 1 } },
    });
    return null;
  }
  // Only never-submitted work may be skipped. Paid work must still reconcile.
  if (
    !task.vendorTaskId &&
    !task.resultCheckpoint &&
    !supported(task.operation, input.market)
  ) {
    await tx.seoTask.updateMany({
      where: { id, ownerId, claimVersion: task.claimVersion, status: task.status },
      data: {
        status: "skipped",
        failReason: "지원이 확인되지 않은 작업입니다.",
        reservedKrw: 0,
        leaseUntil: null,
        claimVersion: { increment: 1 },
      },
    });
    return null;
  }
  if (
    (await tx.seoTask.count({
      where: {
        ownerId,
        status: { in: ["claimed", "submitted"] },
        leaseUntil: { gt: new Date() },
      },
    })) >= 2
  )
    return null;
  if (!task.vendorTaskId && !task.resultCheckpoint && isFreeOperation(task.operation)) {
    // 무료 작업은 유료 결과 수거와 같은 묶음으로 점유된다 — 플랜 거절을 던지면 그 수거까지 되돌려지므로 던지지 않고 건너뜀으로 끝낸다.
    try {
      checkSeoFeature(plan);
    } catch (error) {
      if (!(error instanceof VisibilityError)) throw error;
      await tx.seoTask.updateMany({
        where: { id, ownerId, claimVersion: task.claimVersion, status: task.status },
        data: { status: "skipped", failReason: "현재 플랜에서는 수집하지 않는 작업입니다.", reservedKrw: 0, leaseUntil: null, claimVersion: { increment: 1 } },
      });
      return null;
    }
  } else if (!task.vendorTaskId && !task.resultCheckpoint) {
    checkSeoFeature(plan);
    const units = metricUnits(task.operation, input);
    const reserve = estimate(task.operation, units);
    await checkSeoBudget(
      tx,
      ownerId,
      plan,
      Math.max(0, reserve - task.reservedKrw),
    );
    await tx.seoTask.update({
      where: { id },
      data: { reservedKrw: reserve },
    });
  }
  const changed = await tx.seoTask.updateMany({
    where: {
      id,
      ownerId,
      claimVersion: task.claimVersion,
      OR: [{ leaseUntil: null }, { leaseUntil: { lte: new Date() } }],
    },
    data: {
      status: "claimed",
      claimVersion: { increment: 1 },
      leaseUntil: new Date(Date.now() + LEASE_MS),
    },
  });
  return changed.count
    ? { ...task, status: "claimed", claimVersion: task.claimVersion + 1 }
    : null;
}

/** Commit the submission boundary before any vendor I/O. Stale workers cannot POST. */
export async function beginExecution(task: SeoTask) {
  await prisma.$transaction(async (tx) => {
    await lockOwner(tx, task.ownerId);
    // 6-5: 점유 뒤 실제 제출 직전에도 같은 잠금 안에서 확인 — '끔' 전에 점유한 작업이 끈 뒤 제출되던 경로(codex HIGH).
    // 던지면 executeTask 가 점유를 반납하고(시작 전), 다음 점유 때 관문이 '보내지 않음'으로 닫는다.
    if (!task.vendorTaskId && !task.resultCheckpoint) {
      const current = await tx.seoTask.findFirst({ where: { id: task.id, ownerId: task.ownerId }, include: { audit: { select: { frozenConfig: true } } } });
      if (await scheduledButDisabled(tx, task.ownerId, current?.audit?.frozenConfig))
        throw new VisibilityError("conflict", "정기 재진단이 꺼져 있어 보내지 않습니다.", 409);
    }
    const changed = await tx.seoTask.updateMany({
      where: {
        id: task.id,
        ownerId: task.ownerId,
        claimVersion: task.claimVersion,
        status: "claimed",
        leaseUntil: { gt: new Date() },
      },
      data: { status: "submitted" },
    });
    if (!changed.count)
      throw new VisibilityError(
        "conflict",
        "작업 소유권이 변경되었습니다.",
        409,
      );
  });
}

/** Only never-submitted work may be returned without reconciliation. */
export async function releaseClaim(task: SeoTask) {
  await prisma.$transaction(async (tx) => {
    await lockOwner(tx, task.ownerId);
    await tx.seoTask.updateMany({
      where: {
        id: task.id,
        ownerId: task.ownerId,
        claimVersion: task.claimVersion,
        status: "claimed",
      },
      data: {
        status:
          task.vendorTaskId || task.resultCheckpoint ? "submitted" : "pending",
        leaseUntil: null,
        claimVersion: { increment: 1 },
        ...(!task.vendorTaskId && !task.resultCheckpoint
          ? { reservedKrw: 0 }
          : {}),
      },
    });
  });
}
async function current(tx: Prisma.TransactionClient, task: SeoTask) {
  const row = await tx.seoTask.findFirst({
    where: {
      id: task.id,
      ownerId: task.ownerId,
      claimVersion: task.claimVersion,
      status: "submitted",
      leaseUntil: { gt: new Date() },
    },
  });
  if (!row)
    throw new VisibilityError("conflict", "작업 소유권이 변경되었습니다.", 409);
  return row;
}
/** Identity, result checkpoint and ledger delta commit atomically under the owner lock. */
export async function checkpointTask(
  task: SeoTask,
  vendorTaskId: string | undefined,
  costKrw: number,
  result?: Checkpoint,
) {
  if (!Number.isFinite(costKrw) || costKrw < 0) throw new Error("invalid_cost");
  if (result && Buffer.byteLength(JSON.stringify(result)) > 256 * 1024)
    throw new Error("checkpoint_too_large");
  await prisma.$transaction(async (tx) => {
    await lockOwner(tx, task.ownerId);
    const row = await current(tx, task);
    const delta = Math.max(0, costKrw - row.costKrw);
    if (!row.ledgerRecordedAt || delta > 0)
      await trackCost(
        {
          ownerId: task.ownerId,
          kind: "seo",
          tokensIn: 0,
          tokensOut: 0,
          krw: delta,
        },
        { strict: true, db: tx },
      );
    await tx.seoTask.update({
      where: { id: task.id },
      data: {
        vendorTaskId: vendorTaskId ?? row.vendorTaskId,
        costKrw: Math.max(row.costKrw, costKrw),
        ledgerRecordedAt: row.ledgerRecordedAt ?? new Date(),
        reservedKrw: result ? 0 : Math.max(0, row.reservedKrw - delta),
        ...(result
          ? { resultCheckpoint: result as unknown as Prisma.InputJsonValue }
          : {}),
      },
    });
  });
}
export async function taskResult(task: SeoTask, result: Checkpoint) {
  await prisma.$transaction(
    async (tx) => {
      const plan = await lockOwner(tx, task.ownerId);
      await current(tx, task);
      const audit = await tx.seoAudit.findUniqueOrThrow({
        where: { id: task.auditId },
        select: { domainId: true, market: true, runKey: true },
      });
      const checked = checkpointSchema.parse(result);
      if (isMetricOperation(task.operation)) await writeMetricCheckpoint(tx, task, checked);
      const ids = await writeKeywords(
        tx,
        audit.domainId,
        audit.market,
        result.metrics,
        result.observations,
        plan,
        task.auditId,
        task.operation === "keywords_for_site" ? "keywords_for_site" : task.operation === "naver_volume" ? "naver_searchad" : null,
      );
      // 키워드 한도로 새 네이버 행을 만들지 못하면 조용히 '완료'로 두지 않는다(구글 발견 경로의 기존 동작은 그대로).
      const dropped = task.operation === "naver_volume"
        ? result.metrics.filter((m) => !ids.has(`${m.engine}:${normalizedKeyword(m.keyword)}`)).length
        : 0;
      const rankings = result.observations.flatMap((row) => {
        const keywordId = ids.get(
          `${row.engine}:${normalizedKeyword(row.keyword)}`,
        );
        return keywordId ? [{ keywordId, row }] : [];
      });
      await saveRankings(
        tx,
        audit.domainId,
        task.auditId,
        audit.market,
        audit.runKey,
        rankings,
        new Date(result.observedAt),
      );
      await tx.seoTask.update({
        where: { id: task.id },
        data: {
          status: dropped || hasCollectionIssue(result.issues) ? "partial" : result.pageFailures.length
            ? result.pages.length
              ? "partial"
              : "failed"
            : "completed",
          leaseUntil: null,
          reservedKrw: 0,
          failReason: dropped ? `키워드 한도에 도달해 네이버 검색량 ${dropped}개를 저장하지 못했습니다.`
            : hasCollectionIssue(result.issues) ? "일부 지표를 수집하지 못했습니다." : result.pageFailures.length
            ? "일부 URL 수집에 실패했습니다."
            : null,
          resultCheckpoint: result as unknown as Prisma.InputJsonValue,
        },
      });
    },
    { timeout: 20000 },
  );
}
export async function savedCheckpoint(task: SeoTask) {
  const row = await prisma.seoTask.findUniqueOrThrow({
    where: { id: task.id },
    select: { resultCheckpoint: true },
  });
  return row.resultCheckpoint
    ? checkpointSchema.parse(row.resultCheckpoint)
    : null;
}
export async function markTask(
  task: SeoTask,
  status: string,
  failReason: string,
) {
  await prisma.$transaction(async (tx) => {
    await lockOwner(tx, task.ownerId);
    await tx.seoTask.updateMany({
      where: {
        id: task.id,
        ownerId: task.ownerId,
        claimVersion: task.claimVersion,
      },
      data: {
        status,
        failReason,
        leaseUntil: null,
        ...(status === "failed" ? { reservedKrw: 0 } : {}),
      },
    });
    if (status === "failed" || status === "uncertain") {
      const audit = await tx.seoAudit.findUnique({
        where: { id: task.auditId },
        select: { domainId: true },
      });
      if (audit) await releaseKeywordReservations(tx, audit.domainId);
    }
  });
}
