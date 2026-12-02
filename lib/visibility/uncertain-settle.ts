import type { Prisma } from "@prisma/client";

/**
 * 한 번(한 트랜잭션)에 확정하는 최대 건수(SEO·컨설팅 합계) — 건당 쓰기 3~4회라 적체가 커도 트랜잭션 제한(5초) 안에 끝난다.
 * 남은 건은 다음 호출·다음 크론이 이어 받는다. 수집 트랜잭션은 엔진마다 예산 검사를 부르므로(track.ts) 작게 잡는다.
 */
export const SETTLE_BATCH = 20;
/**
 * 컨설팅 uncertain은 늦은 정산(settleReport)을 허용하는 계약이다(라우트 maxDuration 300초 = 생성 임대 5분).
 * 라우트가 끝난 지 충분히 지난 뒤에만 확정한다 — 늦은 정산과 경합해 결과가 버려지지 않게.
 */
export const CONSULTING_SETTLE_AFTER_MS = 24 * 3600000;

/**
 * 과금 여부를 모르는(uncertain) SEO 작업·컨설팅 리포트의 예약금을 '청구된 것으로 보고' 원장에 확정한다.
 * 예약금으로 남겨 두면 pendingReservedKrw가 기간과 무관하게 매달 합산해 예산을 영구 점유한다(운영 11-27 4,202원 실측).
 * 해제(0원)는 실제 청구를 빠뜨릴 수 있어 쓰지 않는다 — 예약금은 단가 상한 ×1.25라 실제 청구 이상이다.
 * 확정은 이 시점이 속한 달 한 번만 예산에 잡힌다. 상태(uncertain)와 사유는 대조용으로 그대로 둔다.
 * 호출자는 소유자 잠금(lockOwner)을 잡고, 이번 달 지출을 읽기 전에 호출해야 한다.
 */
export async function settleUncertainReservations(
  tx: Prisma.TransactionClient,
  ownerId: string,
  now = new Date(),
) {
  let settled = 0;
  // SEO uncertain은 종착 상태다(제출 여부를 모르면 다시 보내지도, 결과를 받지도 않는다 — lib/seo/pending.ts).
  const tasks = await tx.seoTask.findMany({
    where: { ownerId, status: "uncertain", reservedKrw: { gt: 0 } },
    select: { id: true, auditId: true, reservedKrw: true, ledgerRecordedAt: true, costKrw: true, updatedAt: true },
    orderBy: { id: "asc" },
    take: SETTLE_BATCH,
  });
  for (const task of tasks) {
    // 청구액이 이미 원장에 있으면(응답으로 비용 확인) 남은 예약금은 청구되지 않은 몫이라 해제만 한다.
    const krw = task.ledgerRecordedAt ? 0 : task.reservedKrw;
    const costKrw = Math.max(task.costKrw, krw);
    const result = await tx.seoTask.updateMany({
      where: { id: task.id, ownerId, status: "uncertain", reservedKrw: task.reservedKrw },
      // updatedAt은 그대로 둔다 — 정리는 장부 정리일 뿐 작업 활동이 아니다(버려진 감사 판정·작업 고르기 순서가 updatedAt을 쓴다).
      data: { reservedKrw: 0, updatedAt: task.updatedAt, ...(krw ? { costKrw, ledgerRecordedAt: now } : {}) },
    });
    if (!result.count) continue;
    if (krw) {
      await tx.costLedger.create({ data: { ownerId, kind: "seo", krw, occurredAt: now } });
      // 감사 비용 = 작업 비용 합(audit.ts synthesize). 이미 마감된 감사도 화면 합계가 원장과 맞게 같은 차이만큼 올린다.
      if (costKrw > task.costKrw)
        await tx.seoAudit.updateMany({ where: { id: task.auditId }, data: { costKrw: { increment: costKrw - task.costKrw } } });
    }
    await tx.auditLog.create({ data: {
      actor: ownerId, action: "seo.uncertain_settled", targetType: "seo_task", targetId: task.id,
      payload: { bookedKrw: krw, releasedKrw: task.reservedKrw },
    } });
    settled++;
  }
  // 묶음을 SEO가 다 채웠으면 컨설팅은 다음 호출로 넘긴다(반환값이 묶음 크기면 호출자가 이어서 부른다).
  if (tasks.length >= SETTLE_BATCH) return settled;
  const reports = await tx.consultingReport.findMany({
    where: {
      ownerId, status: "uncertain", ledgerId: null, reservedKrw: { gt: 0 },
      startedAt: { lte: new Date(now.getTime() - CONSULTING_SETTLE_AFTER_MS) },
    },
    select: { id: true, reservedKrw: true },
    orderBy: { id: "asc" },
    take: SETTLE_BATCH - tasks.length,
  });
  for (const report of reports) {
    const ledger = await tx.costLedger.create({
      data: { ownerId, kind: "consulting", krw: report.reservedKrw, occurredAt: now },
    });
    const result = await tx.consultingReport.updateMany({
      where: { id: report.id, ownerId, status: "uncertain", ledgerId: null },
      data: { ledgerId: ledger.id, costKrw: report.reservedKrw, reservedKrw: 0 },
    });
    if (!result.count) {
      await tx.costLedger.delete({ where: { id: ledger.id } });
      continue;
    }
    await tx.auditLog.create({ data: {
      actor: ownerId, action: "consulting.uncertain_settled", targetType: "consulting_report", targetId: report.id,
      payload: { bookedKrw: report.reservedKrw, ledgerId: ledger.id },
    } });
    settled++;
  }
  return settled;
}
