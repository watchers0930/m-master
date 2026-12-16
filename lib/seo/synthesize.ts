// lib/seo/synthesize.ts — 진단 작업 결과를 진단 행(SeoAudit)으로 합성한다(상태·비용·기술 점검·점수). audit.ts 에서 분리(500줄 규칙).
// 기술 점검 = 공급자 판정(checks.ts) + 직접 확인 판정(direct/judge.ts) → 병합(direct/merge.ts) → 점수(score.ts v2).
// 직접 확인이 아직 끝나지 않았는데 진단이 종료 조건에 도달하면 남은 항목은 unknown(사유 deadline). 재합성은 저장된 체크포인트만 쓴다.
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { lockOwner } from "@/lib/visibility/queries";
import { notFound } from "@/lib/visibility/http";
import type { Config } from "./plan";
import { technicalChecks } from "./checks";
import { technicalScore } from "./score";
import { PAYMENT_REQUIRED_MESSAGE } from "./messages";
import { checkpointSchema, type FrozenInput, type Page } from "./adapters/types";
import { directTargets } from "./direct/collect";
import { judgeDirect } from "./direct/judge";
import { mergeChecks } from "./direct/merge";
import { DIRECT_OPERATION, parseDirectCheckpoint } from "./direct/types";

type TaskRow = { status: string; resultCheckpoint: Prisma.JsonValue; operation: string; frozenInput: Prisma.JsonValue };

/** 직접 확인 판정. 직접 확인을 예약하지 않는 과거 진단이면 null(공급자 판정만). */
function directJudgements(config: Config, tasks: TaskRow[], pages: Page[], pending: boolean) {
  const task = tasks.find((t) => t.operation === DIRECT_OPERATION);
  if (!task && !config.directCheck) return null;
  const input = task?.frozenInput as unknown as FrozenInput | undefined;
  const urls = input?.urls ?? pages.map((p) => p.url);
  const targets = directTargets({ host: config.host, urls: urls.length ? urls : (config.paths ?? ["/"]).map((p) => `https://${config.host}${p}`) });
  return judgeDirect(task ? parseDirectCheckpoint(task.resultCheckpoint) : null, {
    targets,
    // 진단이 끝났거나 직접 작업 자체가 끝났으면(부분·실패) 남은 대상은 시간 안에 확인하지 못한 것이다.
    final: !pending || (!!task && !["pending", "claimed", "submitted"].includes(task.status)),
    providerPages: pages,
  });
}

export async function synthesize(ownerId: string, id: string) {
  await prisma.$transaction(async (tx) => {
    await lockOwner(tx, ownerId);
    const audit = await tx.seoAudit.findFirst({
      where: { id, domain: { ownerId } },
      select: { frozenConfig: true, completedAt: true },
    });
    if (!audit) notFound();
    const tasks = await tx.seoTask.findMany({
      where: { auditId: id, ownerId },
      select: {
        status: true,
        costKrw: true,
        resultCheckpoint: true,
        operation: true,
        failReason: true,
        frozenInput: true,
      },
    });
    const config = audit.frozenConfig as unknown as Config;
    const pending =
      config.autoRankings || config.metricScheduling === "waiting" || config.directCheck === "waiting" ||
      tasks.some((t) => ["pending", "claimed", "submitted"].includes(t.status));
    const success = tasks.filter((t) =>
      ["completed", "partial"].includes(t.status),
    ).length;
    // Preserve incomplete automatic collection, including legacy skipped policy markers.
    const automaticIncomplete =
      config.autoRankingsState === "skipped" ||
      config.autoRankingsState === "expired" || config.metricScheduling === "expired";
    const status = pending
      ? "pending"
      : !automaticIncomplete &&
          tasks.every((t) => ["completed", "skipped"].includes(t.status))
        ? "completed"
        : success
          ? "partial"
          : "failed";
    const technical = tasks
      .filter((t) => t.operation.startsWith("onpage") && t.resultCheckpoint)
      .map((t) => checkpointSchema.parse(t.resultCheckpoint));
    const pages = technical.flatMap((t) => t.pages);
    const provider = technicalChecks(
      pages,
      technical.find((t) => t.collection)?.collection,
    );
    const { checks, coefficients } = mergeChecks(provider, directJudgements(config, tasks, pages, pending), technical[0]?.observedAt ?? null);
    const score = technicalScore(checks, coefficients);
    await tx.seoAudit.update({
      where: { id },
      data: {
        status,
        frozenConfig: {
          ...config,
          crawledPages: technical.length
            ? technical.reduce((n, t) => n + (t.crawledPages ?? 0), 0)
            : null,
        } as unknown as Prisma.InputJsonValue,
        costKrw: tasks.reduce((n, t) => n + t.costKrw, 0),
        ...(config.scope === "full" || config.scope === "technical"
          ? { ...score, checks: checks as unknown as Prisma.InputJsonValue }
          : {}),
        completedAt: pending ? null : (audit.completedAt ?? new Date()),
        failReason: tasks.some((t) => t.status === "uncertain")
          ? "과금 대조 및 복구가 필요한 작업이 있습니다."
          : tasks.some((t) => t.failReason === PAYMENT_REQUIRED_MESSAGE)
            ? PAYMENT_REQUIRED_MESSAGE
          : status === "partial" || status === "failed"
            ? "일부 수집이 실패했거나 실행 조건으로 완료되지 않았습니다."
            : null,
      },
    });
  });
}
