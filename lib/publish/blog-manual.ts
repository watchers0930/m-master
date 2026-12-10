// lib/publish/blog-manual.ts — 대장이 직접 올린 네이버 블로그 글을 '게시됨'으로 기록·취소
// 자동 게시(작업자)를 멈춘 뒤(네이버 약관, 12-10) 게시 기록 경로가 작업자 완료(worker.ts completeWorkerClaim)밖에 없어
// 손으로 올린 글이 '미게시'로 남았다 → 다시 켜면 같은 글이 또 게시될 위험.
// 판정(중복 주소·이미 게시·진행 중·승인)은 소유자 행 잠금 트랜잭션 하나에서 하고(동시 기록 직렬화), 기록은 공용 recordSent
// (게시됨·일정·감사)로 남긴다. 작업자가 '결과 불명'으로 남긴 기록은 새로 만들지 않고 그 기록을 확인 완료로 바꾼다.
import { randomBytes } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { VisibilityError } from '@/lib/visibility/errors';
import { loadTarget, publishError } from './claims';
import { isPublishable } from './eligibility';
import { recordSent } from './service';
import { deriveCafeContent } from './derive';
import { parseBlogPostUrl } from './blog-url';

const reject = (code: string, message: string, status = 400): never => { throw new VisibilityError(code, message, status); };
const lockOwner = (tx: Prisma.TransactionClient, ownerId: string) =>
  tx.$queryRaw`SELECT id FROM users WHERE id = ${ownerId} FOR UPDATE`;

export async function recordManualBlogPost(ownerId: string, contentId: string, rawUrl: string) {
  const post = parseBlogPostUrl(rawUrl) ?? reject('invalid_blog_url', '네이버 블로그 글 주소 형식이 아닙니다. 예: https://blog.naver.com/아이디/글번호');
  const { claimId, slotId } = await prisma.$transaction(async tx => {
    await lockOwner(tx, ownerId);
    // 같은 글(글번호)이 다른 콘텐츠에 기록돼 있으면 막는다. 작업자는 PostView·모바일 원본 주소를 저장했으므로 글번호로 비교한다.
    const duplicate = await tx.publishClaim.findFirst({ where: { ownerId, channel: 'blog', status: { in: ['claimed', 'sent'] },
      NOT: { targetId: contentId }, OR: [{ externalId: post.logNo }, { externalUrl: { contains: post.logNo } }] }, select: { id: true } });
    if (duplicate) reject('url_already_recorded', '이미 다른 콘텐츠에 기록된 글 주소입니다.', 409);

    const target = await loadTarget(tx, { type: 'content', id: contentId }, ownerId); // 남의 콘텐츠 404·행 잠금
    const claims = await tx.publishClaim.findMany({ where: { targetType: 'content', targetId: contentId, channel: 'blog',
      destinationKey: 'default', status: { in: ['claimed', 'sent', 'unknown'] } } });
    if (claims.some(c => c.status === 'sent')) publishError('already_published');
    if (claims.some(c => c.status === 'claimed' && c.leaseUntil > new Date())) publishError('claim_held');
    const decision = isPublishable(target, { actorOwnerId: ownerId, channel: 'blog', trigger: 'manual', now: new Date(),
      alreadySent: false, activeClaimHeldByOther: false });
    if (!decision.allowed) publishError(decision.reason);

    const data = { status: 'claimed', trigger: 'manual', leaseUntil: new Date(Date.now() + 10 * 60000),
      externalId: post.logNo, externalUrl: post.url, finishedAt: null, errorCode: null };
    const stale = claims.find(c => c.status !== 'sent'); // 결과 불명·만료된 작업자 기록 = 이 글의 실제 게시를 확인하는 것
    const claim = stale
      ? await tx.publishClaim.update({ where: { id: stale.id }, data })
      : await tx.publishClaim.create({ data: { ownerId, targetType: 'content', targetId: contentId, channel: 'blog',
        destinationKey: 'default', token: randomBytes(32).toString('base64url'), contentVersion: target.type === 'content' ? target.content.updatedAt : null, ...data } });
    // 예약된 블로그 슬롯이 있으면 그것을 게시 완료로 소비한다(새 슬롯을 더 만들어 캘린더에 이중 표시되지 않게)
    const slot = await tx.scheduleSlot.findFirst({ where: { ownerId, contentId, channel: 'blog', status: 'scheduled' },
      orderBy: { scheduledAt: 'asc' }, select: { id: true } });
    return { claimId: claim.id, slotId: slot?.id };
  });
  await recordSent(claimId, { externalId: post.logNo, externalUrl: post.url }, slotId ? { slotId } : undefined);

  let cafe: Awaited<ReturnType<typeof deriveCafeContent>> | { status: 'skipped'; reason: string };
  try { cafe = await deriveCafeContent(ownerId, contentId); }
  catch (error) {
    console.warn('[blog-manual] cafe derive failed', { contentId, type: error instanceof Error ? error.name : 'unknown' });
    cafe = { status: 'skipped', reason: 'derive_failed' };
  }
  return { url: post.url, cafe };
}

/** 잘못 기록한 게시를 취소한다(손으로 기록한 것만). 기록은 지우지 않고 released·cancelled 로 남겨 이력을 보존한다.
 *  카페 파생 초안은 검토 대기 상태로 남으므로 필요하면 콘텐츠 관리에서 반려한다. */
export async function undoManualBlogPost(ownerId: string, contentId: string) {
  return prisma.$transaction(async tx => {
    await lockOwner(tx, ownerId);
    await loadTarget(tx, { type: 'content', id: contentId }, ownerId);
    const claim = await tx.publishClaim.findFirst({ where: { ownerId, targetType: 'content', targetId: contentId, channel: 'blog',
      status: 'sent', trigger: 'manual' } });
    if (!claim) reject('not_manual_record', '손으로 기록한 블로그 게시만 취소할 수 있습니다.', 409);
    await tx.publishClaim.update({ where: { id: claim!.id }, data: { status: 'released', errorCode: 'manual_undo', finishedAt: new Date() } });
    await tx.content.updateMany({ where: { id: contentId, ownerId, status: 'published' }, data: { status: 'draft' } });
    await tx.scheduleSlot.updateMany({ where: { ownerId, contentId, channel: 'blog', status: 'published', externalUrl: claim!.externalUrl },
      data: { status: 'cancelled' } });
    await tx.auditLog.create({ data: { actor: ownerId, action: 'publish.blog_undo', targetType: 'content', targetId: contentId,
      payload: { external_url: claim!.externalUrl } } });
    return { id: contentId };
  });
}
