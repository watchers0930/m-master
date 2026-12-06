// lib/seo/reaudit.ts — 6-5 정기 SEO 재진단(기본 꺼짐). 대장이 주기를 켠 소유자만 대상이다.
// - 시작: 주기(seoReauditDays)가 지난 도메인을 직전 완료 진단(full·research)과 같은 설정으로 다시 진단한다(runAudit — 월 진단 한도·예산·60초 간격 그대로).
// - 이어 가기: 사용자 진단은 화면을 열어 둬야 유료 작업이 차례로 제출된다(크론은 수거만, resume-batch.ts). 정기 재진단은 볼 사람이 없으므로
//   frozenConfig.trigger === "schedule" 인 진단에 한해 이 크론이 화면 대신 processAudit(유료 제출 포함)을 부른다. 예산 검사는 claimTasks 그대로.
// - 비용 상한: 설정 예산(settings.budgetMonthly, 원장 기준 월 합계) + 플랜 월 진단 수 + 도메인당 주기 1회.
import { prisma } from "@/lib/prisma";
import { processAudit, runAudit } from "./audit";
import type { RunInput } from "./plan";
import type { AuditScope, SeoEngine } from "@/types/seo";

export const REAUDIT_DAYS = [7, 14, 30] as const;
export type ReauditDays = (typeof REAUDIT_DAYS)[number];
const TEMPLATE_SCOPES: AuditScope[] = ["full", "research"];
const OWNER_LIMIT = 100;
const DOMAIN_LIMIT = 20;
const ADVANCE_LIMIT = 10;
const ADVANCE_PASSES = 6;
const HARD_CEILING_MS = 270_000;
const PASS_BUDGET_MS = 90_000;

export async function getReauditDays(ownerId: string): Promise<ReauditDays | null> {
  const row = await prisma.setting.findUnique({ where: { ownerId }, select: { seoReauditDays: true } });
  const v = row?.seoReauditDays ?? null;
  return (REAUDIT_DAYS as readonly number[]).includes(v ?? -1) ? (v as ReauditDays) : null;
}

export async function setReauditDays(ownerId: string, days: ReauditDays | null): Promise<ReauditDays | null> {
  await prisma.setting.upsert({ where: { ownerId }, create: { ownerId, seoReauditDays: days }, update: { seoReauditDays: days } });
  return days;
}

type Frozen = { mode?: "instant" | "crawl"; paths?: string[]; engines?: SeoEngine[]; keywords?: string[] };
/** 직전 진단 설정에서 다시 돌릴 입력만 고른다(고른 키워드 id·내부 상태는 넘기지 않는다). */
export function reauditInput(domainId: string, frozen: unknown, day: string): RunInput {
  const f = (frozen && typeof frozen === "object" ? frozen : {}) as Frozen;
  return {
    domainId,
    runKey: `reaudit-${day}`,
    ...(f.mode ? { mode: f.mode } : {}),
    ...(Array.isArray(f.paths) && f.paths.length ? { paths: f.paths } : {}),
    ...(Array.isArray(f.engines) && f.engines.length ? { engines: f.engines } : {}),
    ...(Array.isArray(f.keywords) && f.keywords.length ? { keywords: f.keywords } : {}),
    trigger: "schedule",
  };
}

async function startDue(now: Date, deadline: number) {
  const day = now.toISOString().slice(0, 10);
  const owners = await prisma.setting.findMany({ where: { seoReauditDays: { in: [...REAUDIT_DAYS] } }, select: { ownerId: true, seoReauditDays: true }, take: OWNER_LIMIT });
  const started: string[] = [], skipped: Record<string, number> = {};
  const skip = (why: string) => { skipped[why] = (skipped[why] ?? 0) + 1; };
  for (const o of owners) {
    const domains = await prisma.domain.findMany({ where: { ownerId: o.ownerId }, select: { id: true }, orderBy: { createdAt: "asc" }, take: DOMAIN_LIMIT });
    for (const d of domains) {
      if (Date.now() + PASS_BUDGET_MS >= deadline) { skip("time"); continue; }
      if (await prisma.seoAudit.count({ where: { domainId: d.id, status: "pending" } })) { skip("pending"); continue; }
      const last = await prisma.seoAudit.findFirst({
        where: { domainId: d.id, scope: { in: TEMPLATE_SCOPES } },
        orderBy: { createdAt: "desc" }, select: { createdAt: true, status: true, scope: true, frozenConfig: true },
      });
      if (!last) { skip("no_template"); continue; } // 한 번도 진단하지 않은 도메인은 사람이 먼저 돌린다
      if (now.getTime() - last.createdAt.getTime() < (o.seoReauditDays as number) * 864e5) { skip("not_due"); continue; }
      try {
        const r = await runAudit(o.ownerId, reauditInput(d.id, last.frozenConfig, day), last.scope as AuditScope);
        if (!r.reused) started.push(r.data.id);
      } catch {
        skip("refused"); // 월 한도·예산·간격·공개 호스트 확인 실패 — 다음 실행에서 다시 본다
      }
    }
  }
  return { started, skipped };
}

/** 정기 재진단으로 만든 진행 중 진단만 유료 제출까지 이어 간다(사람이 화면을 연 것과 같은 processAudit). */
async function advanceScheduled(deadline: number) {
  const audits = await prisma.seoAudit.findMany({
    where: { status: "pending", frozenConfig: { path: ["trigger"], equals: "schedule" } },
    select: { id: true, domain: { select: { ownerId: true } } },
    orderBy: [{ resumeAttemptedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
    take: ADVANCE_LIMIT,
  });
  let passes = 0, errors = 0;
  for (const a of audits) {
    for (let i = 0; i < ADVANCE_PASSES && Date.now() + PASS_BUDGET_MS < deadline; i++) {
      try {
        await prisma.seoAudit.update({ where: { id: a.id }, data: { resumeAttemptedAt: new Date() } });
        await processAudit(a.domain.ownerId, a.id);
        passes++;
      } catch {
        errors++; // 예산 초과·벤더 대기 등 — 다음 실행에서 다시
        break;
      }
      const left = await prisma.seoAudit.findUnique({ where: { id: a.id }, select: { status: true } });
      if (left?.status !== "pending") break;
    }
  }
  return { advanced: audits.length, passes, errors };
}

export async function runScheduledReaudits(now: Date = new Date()) {
  const deadline = Date.now() + HARD_CEILING_MS;
  const start = await startDue(now, deadline);
  const advance = await advanceScheduled(deadline);
  return { ...start, ...advance };
}
