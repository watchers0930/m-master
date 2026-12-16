// lib/board/records.ts — ActionReview 조회·전후 비교 연결(I/O). 모든 쿼리는 ownerId 범위.
// 페이지 안 실행들의 결과 참조(auditId·proposalId·확장소재 naverId)를 모아 종류별 쿼리 1회씩 — 실행별 쿼리 없음(N+1 금지, 설계 §4.5).
import { prisma } from "@/lib/prisma";
import type { ActionRecord, ActionType, BeforeAfter } from "@/types/board";
import type { BoardActionListQuery } from "@/schemas/board";
import { afterIds, compareReview, type AfterData, type ReviewRow } from "./compare";
import { BoardError, boardNotFound } from "./errors";

export const REVIEW_SELECT = {
  id: true, itemKey: true, actionType: true, status: true, failCode: true, resultRef: true, preview: true, baseline: true,
  approvedAt: true, executedAt: true, createdAt: true,
} as const;
const AUDIT_SELECT = {
  id: true, domainId: true, scope: true, mode: true, status: true, scoreVersion: true, coverage: true, checks: true,
  createdAt: true, completedAt: true, frozenConfig: true,
} as const;

export async function loadAfter(ownerId: string, reviews: readonly ReviewRow[]): Promise<AfterData> {
  const { auditIds, proposalIds, extensionIds } = afterIds(reviews);
  const [audits, proposals, creatives, extensions] = await Promise.all([
    auditIds.length ? prisma.seoAudit.findMany({ where: { id: { in: auditIds }, domain: { ownerId } }, select: AUDIT_SELECT }) : [],
    proposalIds.length ? prisma.adProposal.findMany({ where: { id: { in: proposalIds }, ownerId }, select: { id: true, status: true } }) : [],
    proposalIds.length ? prisma.adCreative.findMany({
      where: { ownerId, proposalId: { in: proposalIds } }, take: 500,
      select: { naverId: true, name: true, proposalId: true, inspectStatus: true, headline: true, parentNaverId: true },
    }) : [],
    extensionIds.length ? prisma.adExtension.findMany({
      where: { ownerId, naverId: { in: extensionIds } }, select: { naverId: true, type: true, inspectStatus: true, lastSyncedAt: true },
    }) : [],
  ]);
  const byProposal = new Map<string, (typeof creatives)[number][]>();
  for (const c of creatives) if (c.proposalId) byProposal.set(c.proposalId, [...(byProposal.get(c.proposalId) ?? []), c]);
  return {
    audits: new Map(audits.map((a) => [a.id, a])),
    proposals: new Map(proposals.map((p) => [p.id, p])),
    creatives: byProposal,
    extensions: new Map(extensions.flatMap((e) => (e.naverId ? [[e.naverId, { ...e, naverId: e.naverId }] as const] : []))),
  };
}

export function toRecord(review: ReviewRow, data: AfterData): ActionRecord {
  const ref = review.resultRef;
  const comparison = compareReview(review, data);
  return {
    id: review.id, itemKey: review.itemKey, actionType: review.actionType as ActionType,
    status: comparison.executionStatus, failCode: review.failCode,
    resultRef: ref && typeof ref === "object" && !Array.isArray(ref) ? (ref as Record<string, unknown>) : null,
    approvedAt: review.approvedAt.toISOString(), executedAt: review.executedAt?.toISOString() ?? null,
    comparison,
  };
}

export async function recordOf(ownerId: string, review: ReviewRow): Promise<ActionRecord> {
  return toRecord(review, await loadAfter(ownerId, [review]));
}

/** 항목별 가장 최근 실행의 전후(보드 목록용) — 항목 수와 무관하게 쿼리 1회 + 결과 참조 종류별 1회. */
export async function latestByItem(ownerId: string, itemKeys: readonly string[]): Promise<Map<string, BeforeAfter>> {
  if (!itemKeys.length) return new Map();
  const rows = await prisma.actionReview.findMany({
    where: { ownerId, itemKey: { in: [...itemKeys] } }, distinct: ["itemKey"],
    orderBy: [{ itemKey: "asc" }, { createdAt: "desc" }, { id: "desc" }], select: REVIEW_SELECT,
  });
  const data = await loadAfter(ownerId, rows);
  return new Map(rows.map((r) => [r.itemKey, compareReview(r, data)]));
}

/** 실행 기록(GET /api/consulting/board/actions) — 최신순 키셋 페이지. 커서는 내 기록 id(남의 id·없는 id는 400). */
export async function listActionRecords(ownerId: string, q: BoardActionListQuery): Promise<{ items: ActionRecord[]; nextCursor: string | null }> {
  if (q.domainId && !(await prisma.domain.findFirst({ where: { id: q.domainId, ownerId }, select: { id: true } }))) throw boardNotFound();
  const where = { ownerId, ...(q.domainId ? { domainId: q.domainId } : {}), ...(q.itemKey ? { itemKey: q.itemKey } : {}) };
  let cursorWhere = {};
  if (q.cursor) {
    const at = await prisma.actionReview.findFirst({ where: { id: q.cursor, ownerId }, select: { id: true, createdAt: true } });
    if (!at) throw new BoardError("bad_cursor", "목록 위치가 올바르지 않습니다. 처음부터 다시 불러오세요.", 400);
    cursorWhere = { OR: [{ createdAt: { lt: at.createdAt } }, { createdAt: at.createdAt, id: { lt: at.id } }] };
  }
  const rows = await prisma.actionReview.findMany({
    where: { ...where, ...cursorWhere }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: q.limit + 1, select: REVIEW_SELECT,
  });
  const page = rows.slice(0, q.limit);
  const data = await loadAfter(ownerId, page);
  return { items: page.map((r) => toRecord(r, data)), nextCursor: rows.length > q.limit ? page[page.length - 1].id : null };
}
