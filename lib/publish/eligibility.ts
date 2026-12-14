import type { Channel } from '@/types/db';
export type PublishTarget =
  | { type: 'content'; content: { id: string; ownerId: string; channel: string; status: string;
      reviewStatus: string; reviewedBy?: string | null; updatedAt: Date; parentContentId: string | null };
      parent: { reviewStatus: string; ownerId: string; channel: string; status: string } | null }
  | { type: 'idea_job'; job: { id: string; ownerId: string; channel: string; status: string; scheduledAt: Date | null } };
export type PublishContext = {
  actorOwnerId: string; channel: Channel; trigger: 'manual' | 'schedule' | 'worker'; now: Date;
  expectedVersion?: Date; alreadySent: boolean; activeClaimHeldByOther: boolean;
};
export type PublishBlockReason = 'owner_mismatch' | 'channel_mismatch' | 'not_approved' | 'rejected'
  | 'parent_not_approved' | 'parent_not_published' | 'not_human_approved' | 'already_published' | 'claim_held' | 'version_mismatch' | 'not_due' | 'job_not_pending';
export type PublishDecision = { allowed: true } | { allowed: false; reason: PublishBlockReason };
export function isPublishable(target: PublishTarget, ctx: PublishContext): PublishDecision {
  const fail = (reason: PublishBlockReason): PublishDecision => ({ allowed: false, reason });
  const row = target.type === 'content' ? target.content : target.job;
  if (row.ownerId !== ctx.actorOwnerId) return fail('owner_mismatch');
  if (row.channel !== ctx.channel) return fail('channel_mismatch');
  if (target.type === 'content') {
    if (target.content.reviewStatus === 'rejected') return fail('rejected');
    if (target.content.reviewStatus !== 'approved') return fail('not_approved');
    // 무인 발행(작업자)은 소유자가 직접 승인한 글만 — 저장 시 자동 승인(검사 통과 수동 글, reviewedBy=null)은 사람이 읽었다는
    // 뜻이 아니다(codex 12-05 9차 HIGH). 사람이 누르는 수동·예약 발행은 그 행위가 의도이므로 기존대로.
    if (ctx.trigger === 'worker' && target.content.reviewedBy !== ctx.actorOwnerId) return fail('not_human_approved');
    if (target.content.parentContentId && (!target.parent || target.parent.ownerId !== ctx.actorOwnerId || target.parent.reviewStatus !== 'approved')) return fail('parent_not_approved');
    // 카페 본문은 블로그 본문 그대로다(cafe-body.ts) — 블로그보다 먼저 올리면 네이버가 카페 글을 원본으로 볼 수 있다.
    if (target.content.channel === 'naver_cafe' && target.parent?.channel === 'blog' && target.parent.status !== 'published') return fail('parent_not_published');
    if (target.content.status === 'published') return fail('already_published');
  }
  if (ctx.alreadySent) return fail('already_published');
  if (ctx.activeClaimHeldByOther) return fail('claim_held');
  if (target.type === 'content' && ctx.expectedVersion && target.content.updatedAt.getTime() !== ctx.expectedVersion.getTime()) return fail('version_mismatch');
  if (target.type === 'idea_job') {
    if (target.job.status !== 'pending') return fail('job_not_pending');
    if (ctx.trigger === 'schedule' && (!target.job.scheduledAt || target.job.scheduledAt > ctx.now)) return fail('not_due');
  }
  return { allowed: true };
}
