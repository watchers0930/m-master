// lib/board/execute.ts — 보드 승인 실행(POST /api/consulting/board/actions, 설계 §3.3 서버 처리 순서 정본).
// ① (소유자, 멱등키) 기존 기록: 같은 itemKey·actionType·previewHash면 그 기록(200), 다르면 409 idempotency_mismatch.
// ② 미리보기 서버 재계산(prepare.ts — GET 미리보기와 같은 함수) → previewHash 불일치면 409 preview_changed(새 미리보기 동봉).
// ③ 소유자 잠금 안에서: 같은 항목 executing이 10분 안이면 409 action_in_progress(10분 넘은 것은 uncertain으로만 바꾸고 다시 실행하지 않는다),
//    속도 제한(60초 5회, auditLog 계수 — lib/visibility/domains.ts 패턴), ActionReview(executing) insert + 예약 로그.
// ④ 트랜잭션 밖에서 기존 서비스만 호출(seo_reaudit=runAudit, ads_extend_group=createProposal 초안, ads_extensions=applyExtensions).
//    각 서비스의 잠금·원장·멱등(runKey board-{id}, 확장소재 생성 점유)이 중복 실행을 막는다.
// ⑤ executed / failed(failCode) / uncertain 기록 + logAudit(board.action.execute). 실패는 기존 서비스 오류 코드를 그대로 돌려준다.
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit/logger";
import { lockOwner } from "@/lib/visibility/queries";
import { VisibilityError } from "@/lib/visibility/errors";
import { assertExecutionEnabled } from "@/lib/ads/execution";
import { toAdsHttpError } from "@/lib/ads/http";
import { runAudit } from "@/lib/seo/audit";
import { createProposal } from "@/lib/ads/proposals";
import { applyExtensions } from "@/lib/ads/extensions/apply";
import type { ActionRecord } from "@/types/board";
import type { BoardActionBody } from "@/schemas/board";
import type { ReviewRow } from "./compare";
import { BoardError } from "./errors";
import { preparePreview } from "./prepare";
import type { Built } from "./preview";
import { recordOf, REVIEW_SELECT } from "./records";

export const STALE_EXECUTING_MS = 10 * 60_000;
/** 광고 초안이 불확실하게 끝난 뒤 다시 실행을 막는 시간 — 제안 행이 없으면 AI 비용만 나갔을 수 있다(재실행 = 중복 생성 비용). */
export const UNCERTAIN_DRAFT_HOLD_MS = 60 * 60_000;
export const ACTION_RATE_LIMIT = 5;
export const ACTION_RATE_WINDOW_MS = 60_000;
/** 외부 반영 여부를 모르는 오류 — 실패로 단정하지 않고 uncertain(다시 실행하지 않고 기존 원장으로 대조). */
const UNCERTAIN_CODES = new Set(["ads_uncertain", "extension_uncertain", "generation_uncertain"]);

export type ExecuteDeps = {
  runAudit?: typeof runAudit; createProposal?: typeof createProposal; applyExtensions?: typeof applyExtensions; now?: () => Date;
};
type Outcome = { status: "executed" | "failed" | "uncertain"; resultRef: Prisma.InputJsonValue | null; failCode: string | null; error?: unknown };

function replay(existing: ReviewRow & { previewHash: string }, body: BoardActionBody): ReviewRow {
  if (existing.itemKey !== body.itemKey || existing.actionType !== body.actionType || existing.previewHash !== body.previewHash)
    throw new BoardError("idempotency_mismatch", "이 요청 키는 다른 실행에 이미 쓰였습니다.", 409);
  return existing;
}
const findByKey = (ownerId: string, idempotencyKey: string, db: Prisma.TransactionClient | typeof prisma = prisma) =>
  db.actionReview.findUnique({ where: { ownerId_idempotencyKey: { ownerId, idempotencyKey } }, select: { ...REVIEW_SELECT, previewHash: true } });

async function reserve(ownerId: string, body: BoardActionBody, built: Built, now: Date): Promise<{ review: ReviewRow; replayed: boolean } | { held: true }> {
  return prisma.$transaction(async (tx) => {
    await lockOwner(tx, ownerId);
    const dup = await findByKey(ownerId, body.idempotencyKey, tx); // 잠금 대기 중 같은 키가 먼저 들어왔으면 그 기록
    if (dup) return { review: replay(dup, body), replayed: true };
    const open = await tx.actionReview.findMany({
      where: { ownerId, itemKey: body.itemKey, status: { in: ["executing", "uncertain"] } },
      select: { id: true, createdAt: true, approvedAt: true, status: true, actionType: true, domainId: true, preview: true },
    });
    if (open.some((r) => r.status === "executing" && now.getTime() - r.createdAt.getTime() <= STALE_EXECUTING_MS))
      throw new BoardError("action_in_progress", "같은 항목의 실행이 이미 진행 중입니다.", 409);
    // 결과를 모르는 실행(10분 넘은 executing·uncertain)은 다시 실행하기 전에 원장으로 대조한다(codex 12-16 HIGH — 새 멱등키로 중복 과금 금지).
    // 보류는 던지지 않고 돌려준다 — 트랜잭션이 커밋돼야 uncertain 표시가 남는다(던지면 표시까지 롤백된다)
    for (const r of open) if ((await settleOpen(tx, ownerId, r, now)) === "hold") return { held: true as const };
    const recent = await tx.auditLog.count({ where: { actor: ownerId, action: "board.action.reserve", createdAt: { gt: new Date(now.getTime() - ACTION_RATE_WINDOW_MS) } } });
    if (recent >= ACTION_RATE_LIMIT) throw new VisibilityError("rate_limited", "실행 요청이 많습니다. 잠시 후 다시 시도하세요.", 429);
    const review = await tx.actionReview.create({
      data: {
        ownerId, domainId: built.domainId, itemKey: body.itemKey, actionType: body.actionType, idempotencyKey: body.idempotencyKey,
        previewHash: built.preview.previewHash, evidenceHash: built.preview.evidenceHash,
        preview: built.preview as unknown as Prisma.InputJsonValue, baseline: built.baseline as unknown as Prisma.InputJsonValue,
        status: "executing", approvedAt: now,
      },
      select: REVIEW_SELECT,
    });
    await tx.auditLog.create({ data: { actor: ownerId, action: "board.action.reserve", targetType: "action_review", targetId: review.id, payload: { itemKey: body.itemKey, actionType: body.actionType } } });
    return { review, replayed: false };
  });
}

type OpenReview = { id: string; approvedAt: Date; actionType: string; domainId: string | null; preview: Prisma.JsonValue };
/** 결과를 모르는 실행 1건 대조. 반영이 확인되면 executed, 반영이 없음이 확실하면 failed(다시 실행 허용), 모르면 막는다.
 *  - seo_reaudit: 유료 작업은 진단 행에 딸려 있다 → runKey 진단이 없으면 제출된 유료 작업도 없다.
 *  - ads_extend_group: 승인 뒤 그 그룹에 생긴 확장 제안이 있으면 executed. 없으면 AI 비용만 나갔을 수 있어 1시간 막는다.
 *  - ads_extensions: 확장소재 생성 점유(유형별 유일)가 재전송을 막으므로 다시 실행해도 중복 등록이 없다. */
async function settleOpen(tx: Prisma.TransactionClient, ownerId: string, r: OpenReview, now: Date): Promise<"settled" | "hold"> {
  const done = (resultRef: Prisma.InputJsonValue | typeof Prisma.DbNull, status: "executed" | "failed", failCode: string | null) =>
    tx.actionReview.updateMany({ where: { id: r.id, status: { in: ["executing", "uncertain"] } }, data: { status, resultRef, failCode, executedAt: status === "executed" ? now : undefined } });
  if (r.actionType === "seo_reaudit" && r.domainId) {
    const made = await tx.seoAudit.findUnique({ where: { domainId_runKey: { domainId: r.domainId, runKey: `board-${r.id}` } }, select: { id: true, domain: { select: { ownerId: true } } } });
    if (made && made.domain.ownerId === ownerId) { await done({ auditId: made.id }, "executed", null); return "settled"; }
    await done(Prisma.DbNull, "failed", "reconciled_not_started"); return "settled";
  }
  if (r.actionType === "ads_extend_group") {
    const refs = (r.preview as { target?: { refs?: Record<string, string> } } | null)?.target?.refs ?? {};
    const made = refs.nccAdgroupId ? await tx.adProposal.findFirst({
      where: { ownerId, kind: "extend_group", targetAdgroupId: refs.nccAdgroupId, createdAt: { gte: r.approvedAt } }, orderBy: { createdAt: "asc" }, select: { id: true },
    }) : null;
    if (made) { await done({ proposalId: made.id }, "executed", null); return "settled"; }
    if (now.getTime() - r.approvedAt.getTime() < UNCERTAIN_DRAFT_HOLD_MS) {
      await tx.actionReview.updateMany({ where: { id: r.id, status: "executing" }, data: { status: "uncertain", failCode: "stale_executing" } });
      return "hold";
    }
    await done(Prisma.DbNull, "failed", "reconciled_not_found"); return "settled";
  }
  await done(Prisma.DbNull, "failed", "reconciled_rerun_safe"); return "settled";
}
const UNCERTAIN_HELD_MESSAGE = "직전 초안 생성 결과를 확인하지 못했습니다. 중복 비용을 막기 위해 1시간 뒤에 다시 실행할 수 있습니다 — 광고 제안 목록에서 먼저 확인하세요.";

function classify(error: unknown): Outcome {
  const mapped = toAdsHttpError(error);
  if (mapped instanceof VisibilityError)
    return { status: UNCERTAIN_CODES.has(mapped.code) ? "uncertain" : "failed", resultRef: null, failCode: mapped.code, error: mapped };
  return { status: "uncertain", resultRef: null, failCode: "internal_error", error };
}

async function run(ownerId: string, reviewId: string, built: Built, deps: ExecuteDeps): Promise<Outcome> {
  const exec = built.exec;
  try {
    if (exec.type === "seo_reaudit") {
      const runKey = `board-${reviewId}`;
      try {
        const r = await (deps.runAudit ?? runAudit)(ownerId, { ...exec.input, domainId: exec.domainId, runKey }, exec.scope as Parameters<typeof runAudit>[2]);
        return { status: "executed", resultRef: { auditId: r.data.id }, failCode: null };
      } catch (error) {
        // 진단 행이 이미 만들어졌으면(첫 처리 중 오류) 실행은 된 것 — 진행은 그 진단의 상태가 보여 준다.
        const made = await prisma.seoAudit.findUnique({ where: { domainId_runKey: { domainId: exec.domainId, runKey } }, select: { id: true } });
        if (made) return { status: "executed", resultRef: { auditId: made.id }, failCode: null };
        throw error;
      }
    }
    if (exec.type === "ads_extend_group") {
      const p = await (deps.createProposal ?? createProposal)(ownerId, { accountId: exec.accountId, kind: "extend_group", targetAdgroupId: exec.nccAdgroupId, seeds: exec.seeds });
      return { status: "executed", resultRef: { proposalId: p.id }, failCode: null };
    }
    const r = await (deps.applyExtensions ?? applyExtensions)(ownerId, exec.groupRowId, exec.extensions);
    return { status: "executed", resultRef: { outcomes: r.outcomes.map((o) => ({ type: o.type, result: o.result, naverId: o.naverId })) }, failCode: null };
  } catch (error) {
    return classify(error);
  }
}

export async function executeBoardAction(ownerId: string, body: BoardActionBody, deps: ExecuteDeps = {}): Promise<{ record: ActionRecord; created: boolean }> {
  const now = (deps.now ?? (() => new Date()))();
  const existing = await findByKey(ownerId, body.idempotencyKey);
  if (existing) return { record: await recordOf(ownerId, replay(existing, body)), created: false };
  if (body.actionType === "ads_extensions") assertExecutionEnabled(); // 503 ads_paused(기존 비상 정지 스위치)
  const built = await preparePreview(ownerId, body.itemKey, body.actionType, body.input?.extensions, now);
  if (built.preview.previewHash !== body.previewHash)
    throw new BoardError("preview_changed", "승인한 뒤 근거나 제안이 바뀌었습니다. 다시 확인하고 승인하세요.", 409, { preview: built.preview });
  let reserved: { review: ReviewRow; replayed: boolean };
  try {
    const r = await reserve(ownerId, body, built, now);
    if ("held" in r) throw new BoardError("action_uncertain", UNCERTAIN_HELD_MESSAGE, 409);
    reserved = r;
  } catch (error) {
    // 같은 멱등키 동시 요청이 유일 제약에서 만났다 — 먼저 들어간 기록으로 답한다.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const dup = await findByKey(ownerId, body.idempotencyKey);
      if (dup) return { record: await recordOf(ownerId, replay(dup, body)), created: false };
    }
    throw error;
  }
  if (reserved.replayed) return { record: await recordOf(ownerId, reserved.review), created: false };
  const outcome = await run(ownerId, reserved.review.id, built, deps);
  await prisma.actionReview.updateMany({
    where: { id: reserved.review.id, ownerId, status: "executing" },
    data: { status: outcome.status, resultRef: outcome.resultRef ?? Prisma.DbNull, failCode: outcome.failCode, executedAt: new Date() },
  });
  await logAudit({ actor: ownerId, action: "board.action.execute", targetType: "action_review", targetId: reserved.review.id,
    payload: { itemKey: body.itemKey, actionType: body.actionType, status: outcome.status } });
  if (outcome.status === "failed") throw outcome.error; // 기존 서비스 오류 코드 그대로(기록은 failed — 같은 키 재요청은 그 기록을 돌려준다)
  const review = await prisma.actionReview.findFirstOrThrow({ where: { id: reserved.review.id, ownerId }, select: REVIEW_SELECT });
  return { record: await recordOf(ownerId, review), created: true };
}
