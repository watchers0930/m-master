// lib/seo/direct/run.ts — seo_direct 작업 실행(execute.ts 분기). 공급자 호출·과금이 없다 — 'uncertain'을 만들지 않는다.
// - 점유가 유효할 때만 시작한다(beginExecution). 대상 사이트 요청(collect)은 DB 트랜잭션 밖에서 한다.
// - 저장된 체크포인트가 있으면 확인된 결과를 재사용하고 남은 것만 확인한다. 시간 예산 안에 다 못 하면 체크포인트를 남기고
//   대기(pending)로 돌려 다음 점유에서 이어 간다. MAX_RUNS 번 넘게 이어 가도 남으면 부분(partial)으로 끝낸다(남은 항목은 deadline).
// - 중간에 프로세스가 끊겨도 저장본은 남고(점유 만료 → recoverExpired/nextTasks 가 다시 집는다), 같은 URL 을 다시 요청하지 않는다.
import { Prisma, type SeoTask } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { lockOwner } from "@/lib/visibility/queries";
import { beginExecution, markTask } from "../tasks";
import type { FrozenInput } from "../adapters/types";
import { collectDirect, type CollectDeps } from "./collect";
import { parseDirectCheckpoint, type DirectCheckpoint } from "./types";

export const MAX_RUNS = 5;
export const CHECKPOINT_LIMIT = 256 * 1024;
export const DIRECT_FAILED = "사이트 직접 확인에 실패했습니다.";
export const DIRECT_PARTIAL = "시간 안에 직접 확인하지 못한 항목이 있습니다.";

/** 256KB 상한을 넘으면 판정에 덜 중요한 텍스트부터 줄인다(헤딩 목록·meta 원문·리다이렉트 주소). 그래도 넘으면 null. */
export function fitCheckpoint(cp: DirectCheckpoint): DirectCheckpoint | null {
  const size = (v: unknown) => Buffer.byteLength(JSON.stringify(v));
  if (size(cp) <= CHECKPOINT_LIMIT) return cp;
  const next = structuredClone(cp);
  for (const p of next.pages) {
    if (p.finalUrl) p.finalUrl = p.finalUrl.slice(0, 300);
    if (p.html) { p.html.headings = p.html.headings.slice(0, 50); p.html.metaRobots = p.html.metaRobots.map((m) => m.slice(0, 100)); }
  }
  return size(next) <= CHECKPOINT_LIMIT ? next : null;
}

async function save(task: SeoTask, cp: DirectCheckpoint, status: "completed" | "partial" | "pending", failReason: string | null) {
  await prisma.$transaction(async (tx) => {
    await lockOwner(tx, task.ownerId);
    // 낡은 작업자(점유 만료·다른 작업자가 다시 점유)는 쓰지 못한다.
    const changed = await tx.seoTask.updateMany({
      where: { id: task.id, ownerId: task.ownerId, claimVersion: task.claimVersion, status: "submitted", leaseUntil: { gt: new Date() } },
      data: {
        status, failReason, leaseUntil: null, reservedKrw: 0,
        resultCheckpoint: cp as unknown as Prisma.InputJsonValue,
        ...(status === "pending" ? { claimVersion: { increment: 1 } } : {}),
      },
    });
    if (!changed.count) throw new Error("direct_lease_lost");
  });
}

export async function executeDirectCheck(task: SeoTask, input: FrozenInput, deps: CollectDeps = {}) {
  // 점유가 유효할 때만 진행한다(낡은 작업자는 여기서 멈춘다 — 던지면 execute.ts 가 점유를 반납한다).
  await beginExecution(task);
  const prev = parseDirectCheckpoint(task.resultCheckpoint);
  let cp: DirectCheckpoint;
  try {
    cp = await collectDirect({ host: input.host, urls: input.urls ?? [] }, prev, deps);
  } catch (error) {
    console.error("[seo/direct] 확인 실패:", error instanceof Error ? error.name : "unknown");
    if (prev) await save(task, prev, "partial", DIRECT_FAILED).catch(() => markTask(task, "failed", DIRECT_FAILED));
    else await markTask(task, "failed", DIRECT_FAILED);
    return;
  }
  const fitted = fitCheckpoint(cp);
  if (!fitted) {
    if (prev) await save(task, prev, "partial", DIRECT_PARTIAL);
    else await markTask(task, "failed", DIRECT_FAILED);
    return;
  }
  const status = fitted.done ? "completed" : fitted.runs >= MAX_RUNS ? "partial" : "pending";
  await save(task, fitted, status, status === "partial" ? DIRECT_PARTIAL : null);
}
