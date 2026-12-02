import { prisma } from "@/lib/prisma";
import { lockOwner } from "./queries";
import { CONSULTING_SETTLE_AFTER_MS, SETTLE_BATCH, settleUncertainReservations } from "./uncertain-settle";

/** 크론 한 번에 정리에 쓰는 시간 상한 — 같은 크론의 SEO 결과 수거(90초 여유 필요, resume-batch.ts) 몫을 남긴다. */
const SWEEP_BUDGET_MS = 20_000;
/** 크론 한 번에 살펴보는 소유자 수 상한(종류별). */
const OWNER_SCAN = 100;

/**
 * 소유자별 독립 커밋으로 미확정 예약금을 정리한다(SEO 15분 크론). 예산 검사 안의 정리는 그 검사가 거절되면
 * 함께 롤백되므로, 미확정 예약금이 예산을 막고 있는 바로 그 상황에서도 정리가 남도록 이 경로가 필요하다.
 */
export async function settleUncertainForAllOwners(now = new Date()) {
  const started = Date.now();
  let owners: string[];
  try {
    // 탐색 실패가 같은 크론의 결과 수거를 막지 않게 격리한다. 한 번에 보는 소유자 수도 제한한다.
    const [tasks, reports] = await Promise.all([
      prisma.seoTask.findMany({
        where: { status: "uncertain", reservedKrw: { gt: 0 } },
        select: { ownerId: true }, distinct: ["ownerId"], take: OWNER_SCAN,
      }),
      prisma.consultingReport.findMany({
        where: {
          status: "uncertain", ledgerId: null, reservedKrw: { gt: 0 },
          startedAt: { lte: new Date(now.getTime() - CONSULTING_SETTLE_AFTER_MS) },
        },
        select: { ownerId: true }, distinct: ["ownerId"], take: OWNER_SCAN,
      }),
    ]);
    owners = [...new Set([...tasks, ...reports].map((r) => r.ownerId))];
  } catch (error) {
    console.error("[uncertain-sweep] 탐색 실패:", error instanceof Error ? error.name : "unknown");
    return { settled: 0, failed: 1 };
  }
  // 매번 순서를 섞는다 — 앞선 소유자가 계속 실패·지연해도 뒤 소유자가 영영 차례를 못 받는 일이 없게.
  for (let i = owners.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [owners[i], owners[j]] = [owners[j], owners[i]];
  }
  let settled = 0, failed = 0;
  // 소유자 하나의 실패가 다른 소유자·같은 크론의 결과 수거를 막지 않게 한다. 실패 수는 크론 기록(failed)에 남는다.
  for (const ownerId of owners) {
    try {
      // 한 묶음(SETTLE_BATCH)씩 커밋 — 묶음이 꽉 차면 남은 건을 이어서, 시간 상한이 되면 다음 크론으로 넘긴다.
      for (;;) {
        if (Date.now() - started > SWEEP_BUDGET_MS) return { settled, failed };
        const count = await prisma.$transaction(async (tx) => {
          await lockOwner(tx, ownerId);
          return settleUncertainReservations(tx, ownerId, now);
        });
        settled += count;
        if (count < SETTLE_BATCH) break;
      }
    } catch (error) {
      failed++;
      console.error("[uncertain-sweep] 정리 실패:", error instanceof Error ? error.name : "unknown");
    }
  }
  return { settled, failed };
}
