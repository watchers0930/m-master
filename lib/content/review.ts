import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { notFound, VisibilityError } from '@/lib/visibility/http';
import type { ContentEditInput, ContentReviewInput } from '@/schemas/content';
import { factCheckResultSchema } from '@/schemas/content-fact-check';
import type { FactCheckResult } from '@/types/content-fact-check';
import { checkContentFacts, FACT_CHECK_FAILED, isBrandVoiceChannel, requiresFactReview, savedCardText } from './fact-check';

export const ACTIVE_CLAIMS = ['claimed', 'sent', 'unknown'];
export function contentConflict(code: string, updatedAt?: Date): never {
  const error = new VisibilityError(code, '콘텐츠 상태가 변경되었습니다. 최신 내용을 확인하세요.', 409);
  throw Object.assign(error, updatedAt ? { details: { updated_at: updatedAt.toISOString() } } : {});
}
/** All editors and publishers take this row lock before reading state. */
export async function lockContent(tx: Prisma.TransactionClient, ownerId: string, id: string) {
  await tx.$queryRaw`SELECT id FROM contents WHERE id = ${id} AND owner_id = ${ownerId} FOR UPDATE`;
  const row = await tx.content.findFirst({ where: { id, ownerId } });
  if (!row) notFound();
  return row;
}
export async function assertNoPublishClaim(tx: Prisma.TransactionClient, ownerId: string, id: string) {
  const claims = await tx.$queryRaw<{ id: string }[]>`SELECT p.id FROM publish_claims p
    WHERE p.owner_id=${ownerId} AND p.target_type='content' AND p.status IN ('claimed','unknown')
    AND (p.target_id=${id} OR EXISTS (SELECT 1 FROM contents c WHERE c.id=p.target_id
      AND c.owner_id=${ownerId} AND c.parent_content_id=${id})) LIMIT 1`;
  if (claims.length) contentConflict('publish_in_progress');
}
export function nextContentVersion(previous: Date) {
  return new Date(Math.max(Date.now(), previous.getTime() + 1));
}
async function audit(tx: Prisma.TransactionClient, ownerId: string, id: string, action: string, payload?: Prisma.InputJsonValue) {
  await tx.auditLog.create({ data: { actor: ownerId, targetType: 'content', targetId: id, action, payload } });
}
export async function reviewContentRecord(ownerId: string, id: string, input: ContentReviewInput) {
  return prisma.$transaction(async tx => {
    const row = await lockContent(tx, ownerId, id);
    await assertNoPublishClaim(tx, ownerId, id);
    const target = { approve: 'approved', reject: 'rejected', request_review: 'pending_review' }[input.decision];
    // 저장 시 자동 승인된 글(검사 통과 수동 글, reviewedBy 없음)을 사람이 '승인'하면 승인 기록을 남긴다 —
    // 무인 자동 발행은 사람 승인 기록이 있는 글만 내보낸다(codex 12-05 9차 HIGH, lib/publish/eligibility.ts).
    const confirmAuto = target === 'approved' && row.reviewStatus === 'approved' && row.reviewedBy !== ownerId;
    if (row.reviewStatus === target && !confirmAuto) return { ...row, changed: false };
    if (row.updatedAt.getTime() !== Date.parse(input.expected_updated_at)) contentConflict('version_conflict', row.updatedAt);
    if (input.decision !== 'request_review' && row.reviewStatus !== 'pending_review' && !confirmAuto) contentConflict('invalid_transition');
    const result = await tx.content.updateMany({ where: { id, ownerId, updatedAt: row.updatedAt }, data: {
      reviewStatus: target, updatedAt: nextContentVersion(row.updatedAt),
      reviewedAt: target === 'pending_review' ? null : new Date(),
      reviewedBy: target === 'pending_review' ? null : ownerId,
    } });
    if (result.count !== 1) contentConflict('version_conflict');
    await audit(tx, ownerId, id, `content.review_${input.decision === 'request_review' ? 'request' : input.decision}`, { reason: input.reason ?? null });
    const updated = await tx.content.findFirstOrThrow({ where: { id, ownerId } });
    return { ...updated, changed: true };
  });
}
export async function editContentRecord(ownerId: string, id: string, input: ContentEditInput) {
  return updateContentBody(ownerId, id, new Date(input.expected_updated_at), {
    topic: input.topic, textBody: input.text_body, keywords: input.keywords,
  });
}
export async function updateContentBody(ownerId: string, id: string, expected: Date,
  data: Pick<Prisma.ContentUpdateManyMutationInput, 'topic' | 'textBody' | 'keywords' | 'bodyImageUrls'>) {
  return prisma.$transaction(async tx => {
    const row = await lockContent(tx, ownerId, id);
    await assertNoPublishClaim(tx, ownerId, id);
    if (row.status === 'published') contentConflict('already_published');
    if (row.updatedAt.getTime() !== expected.getTime()) contentConflict('version_conflict', row.updatedAt);
    const nextImages = pickList(data.bodyImageUrls, row.bodyImageUrls ?? []);
    // 이미지만 고쳐도 카드가 남아 있으면 다시 검사한다 — 카드 글 기록이 없는 행이 승인으로 남지 않게(codex 3차 MED-7).
    const hasTextEdit = data.textBody !== undefined || data.topic !== undefined || data.keywords !== undefined
      || (data.bodyImageUrls !== undefined && savedCardText(nextImages, row.factCheck) !== undefined);
    // 본문·주제·키워드가 바뀌면 생성 때와 같은 검사기로 다시 검사한다(저장된 근거 숫자 + 최신 사실표).
    // 검사 기록이 없는 옛 글도 같은 검사를 거친다 — 근거가 없으니 숫자는 모두 확인 대상(codex HIGH-4·5·6).
    const factCheck = hasTextEdit ? await recheckFacts(tx, ownerId, row, {
      text: pick(data.textBody, row.textBody ?? ''), topic: pick(data.topic, row.topic), keywords: pickList(data.keywords, row.keywords),
      bodyImageUrls: nextImages,
    }) : undefined;
    const reset = row.reviewStatus === 'approved' && (row.origin === 'auto' || (!!factCheck && requiresFactReview(factCheck)));
    // 승인 상태는 유지되는 수정이라도 사람 승인 기록은 지운다 — 승인한 뒤 바뀐 내용이 다시 확정 없이 무인 발행되지 않게
    // (codex 12-06 10차 HIGH). 사람 승인 기록은 블로그 무인 발행만 보므로 블로그 글에만 적용한다 — 수동 발행은 승인 상태만 보므로
    // 그대로 되고, 화면에는 '승인 확정'이 다시 보인다(ContentReviewBar).
    const unconfirm = !reset && row.channel === 'blog' && row.reviewStatus === 'approved' && !!row.reviewedBy;
    const changed = await tx.content.updateMany({ where: { id, ownerId, updatedAt: expected }, data: {
      ...data, ...(factCheck ? { factCheck: factCheck as unknown as Prisma.InputJsonValue } : {}), updatedAt: nextContentVersion(row.updatedAt),
      ...(reset ? { reviewStatus: 'pending_review', reviewedAt: null, reviewedBy: null } : {}),
      ...(unconfirm ? { reviewedAt: null, reviewedBy: null } : {}),
    } });
    if (changed.count !== 1) contentConflict('version_conflict');
    await audit(tx, ownerId, id, 'content.edit');
    if (reset) await audit(tx, ownerId, id, 'content.review_reset');
    if (unconfirm) await audit(tx, ownerId, id, 'content.review_unconfirm');
  });
}

type StringUpdate = string | Prisma.StringFieldUpdateOperationsInput | Prisma.NullableStringFieldUpdateOperationsInput | null | undefined;
function pick(next: StringUpdate, current: string): string {
  if (next === undefined) return current;
  if (next === null) return '';
  return typeof next === 'string' ? next : next.set ?? '';
}
function pickList(next: Prisma.ContentUpdateManyMutationInput['keywords' | 'bodyImageUrls'], current: string[]): string[] {
  if (next === undefined) return current;
  return Array.isArray(next) ? next : next.set ?? current;
}
async function recheckFacts(tx: Prisma.TransactionClient, ownerId: string,
  row: { channel: string; factCheck: Prisma.JsonValue | null; bodyImageUrls: string[] },
  next: { text: string; topic: string; keywords: string[]; bodyImageUrls: string[] }): Promise<FactCheckResult> {
  const saved = factCheckResultSchema.safeParse(row.factCheck);
  const setting = await tx.setting.findUnique({ where: { ownerId }, select: { brandGuide: true } });
  // 카드 이미지 글은 수정 화면에서 바뀌지 않는다 — 생성 때 보존한 글로 다시 검사하고, 없으면 검토 대기(codex 2차 HIGH-3).
  const imageText = savedCardText(next.bodyImageUrls, row.factCheck);
  if (imageText === null) return { ...FACT_CHECK_FAILED };
  // 저장된 제목·태그는 AI가 만든 것일 수 있으므로 근거가 아니라 검사 대상이다(codex 2차 HIGH-4). 근거는 생성 때 저장한 숫자뿐.
  return checkContentFacts({
    text: [next.topic, next.text, next.keywords.join(' ')].join('\n\n'), evidence: '', topic: '', keywords: [],
    imageText,
    brandGuide: (setting?.brandGuide ?? {}) as Record<string, unknown>,
    brandVoice: isBrandVoiceChannel(row.channel),
    supportedKeys: saved.success ? saved.data.supported_keys ?? [] : [],
  });
}
