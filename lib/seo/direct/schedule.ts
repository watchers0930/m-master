// lib/seo/direct/schedule.ts — onpage 작업이 끝나면(완료·부분·실패·건너뜀·미확정 — 어느 쪽이든 공급자 결과와 무관하게 근거를 만들 수 있다)
// 무료 직접 확인 작업(seo_direct)을 1회 예약한다. scheduleMetricTasks 와 같은 위치·소유자 잠금. 외부 I/O 없음.
// - 대상 URL: onpage 체크포인트의 pages[].url(없으면 진단 경로 paths ?? ["/"]의 https 주소), 최대 20개.
// - frozenConfig.directCheck 가 "waiting" 인 진단만(과거 진단은 새 작업을 얻지 않는다). 예약 후 "scheduled".
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { lockOwner } from "@/lib/visibility/queries";
import { notFound } from "@/lib/visibility/http";
import { checkpointSchema } from "../adapters/types";
import { taskData, type Config } from "../plan";
import { directTargets } from "./collect";
import { DIRECT_OPERATION } from "./types";
const ACTIVE = ["pending", "claimed", "submitted"];

export async function scheduleDirectCheck(ownerId: string, id: string) {
  await prisma.$transaction(async (tx) => {
    await lockOwner(tx, ownerId);
    const audit = await tx.seoAudit.findFirst({ where: { id, domain: { ownerId } }, select: { frozenConfig: true, runKey: true } });
    if (!audit) notFound();
    const config = audit.frozenConfig as unknown as Config;
    if (config.directCheck !== "waiting") return;
    const onpage = await tx.seoTask.findMany({
      where: { auditId: id, ownerId, operation: { in: ["onpage_instant", "onpage_crawl"] } },
      select: { status: true, resultCheckpoint: true },
    });
    if (onpage.some((t) => ACTIVE.includes(t.status))) return;
    const found = onpage.flatMap((t) => checkpointSchema.safeParse(t.resultCheckpoint).data?.pages.map((p) => p.url) ?? []);
    const fallback = (config.paths ?? ["/"]).map((p) => `https://${config.host}${p.startsWith("/") ? p : `/${p}`}`);
    let urls = directTargets({ host: config.host, urls: found });
    if (!urls.length) urls = directTargets({ host: config.host, urls: fallback });
    await tx.seoTask.createMany({
      data: [{
        ...taskData({ operation: DIRECT_OPERATION, itemKey: "-", frozenInput: { host: config.host, market: config.market, urls }, reservedKrw: 0,
          ...(urls.length ? { status: "pending" } : { status: "skipped", failReason: "직접 확인할 주소가 없습니다." }) }, ownerId, audit.runKey),
        auditId: id,
      }],
      skipDuplicates: true,
    });
    await tx.seoAudit.update({ where: { id }, data: { frozenConfig: { ...config, directCheck: "scheduled" } as unknown as Prisma.InputJsonValue } });
  });
}
