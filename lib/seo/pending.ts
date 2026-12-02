import { Prisma } from "@prisma/client";
import { FREE_OPERATIONS } from "./adapters/metric-contract";
/** A crashed worker may have submitted before receiving an ID. Never automatically re-POST. */
export async function recoverExpired(
  tx: Prisma.TransactionClient,
  ownerId: string,
  auditId: string,
) {
  await releaseExpiredClaims(tx, ownerId, auditId);
  await tx.seoTask.updateMany({
    where: {
      ownerId,
      auditId,
      status: "claimed",
      OR: [{ leaseUntil: null }, { leaseUntil: { lte: new Date() } }],
    },
    data: {
      status: "submitted",
      leaseUntil: null,
      claimVersion: { increment: 1 },
    },
  });
  const expired = {
    ownerId,
    auditId,
    status: "submitted",
    OR: [{ leaseUntil: null }, { leaseUntil: { lte: new Date() } }],
  };
  // 무료 작업(네이버 검색량)은 중단돼도 과금이 없다 — '과금 미확정'으로 묶지 않고 다시 대기로 돌려 다음 실행이 재조회한다.
  await tx.seoTask.updateMany({
    where: { ...expired, vendorTaskId: null, resultCheckpoint: { equals: Prisma.DbNull }, operation: { in: FREE_OPERATIONS } },
    data: { status: "pending", leaseUntil: null, claimVersion: { increment: 1 } },
  });
  await tx.seoTask.updateMany({
    where: {
      ...expired,
      vendorTaskId: null,
      resultCheckpoint: { equals: Prisma.DbNull },
    },
    data: {
      status: "uncertain",
      failReason: "submission_uncertain",
      leaseUntil: null,
      claimVersion: { increment: 1 },
    },
  });
}

/** Safe cleanup also runs before replacing an audit or deleting a domain. */
export async function releaseExpiredClaims(
  tx: Prisma.TransactionClient,
  ownerId: string,
  auditId?: string,
  domainId?: string,
) {
  // A claim is not permission to POST until beginExecution commits. Invalidate stale workers.
  await tx.seoTask.updateMany({
    where: {
      ownerId,
      auditId,
      ...(domainId ? { audit: { domainId, domain: { ownerId } } } : {}),
      status: "claimed",
      vendorTaskId: null,
      resultCheckpoint: { equals: Prisma.DbNull },
      OR: [{ leaseUntil: null }, { leaseUntil: { lte: new Date() } }],
    },
    data: {
      status: "pending",
      reservedKrw: 0,
      leaseUntil: null,
      claimVersion: { increment: 1 },
    },
  });
}
