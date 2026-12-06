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
/** 기준이 될 수 있는 진단 상태 — 실패한 진단 설정으로 유료 재진단을 시작하지 않는다(codex 5차 MED). */
const TEMPLATE_STATUSES = ["completed", "partial"];
const OWNER_PAGE = 500;
const OWNER_HARD_CAP = 20_000; // 안전 상한(가벼운 id 조회만)
const DOMAIN_SCAN_LIMIT = 500;
const ADVANCE_LIMIT = 10;
const ADVANCE_PASSES = 6;
const HARD_CEILING_MS = 270_000;
const START_BUDGET_MS = 130_000;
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

type Frozen = { mode?: "instant" | "crawl"; paths?: string[]; engines?: SeoEngine[]; keywords?: string[]; keywordIds?: string[] };
/** 직전 진단 설정에서 다시 돌릴 입력만 고른다(내부 상태는 넘기지 않는다). 사람이 고른 순위 키워드(keywordIds)는 그대로 — 빼면 자동 순위로 바뀐다(codex 5차 MED). */
export function reauditInput(domainId: string, frozen: unknown, day: string): RunInput {
  const f = (frozen && typeof frozen === "object" ? frozen : {}) as Frozen;
  return {
    domainId,
    runKey: `reaudit-${day}`,
    ...(f.mode ? { mode: f.mode } : {}),
    ...(Array.isArray(f.paths) && f.paths.length ? { paths: f.paths } : {}),
    ...(Array.isArray(f.engines) && f.engines.length ? { engines: f.engines } : {}),
    ...(Array.isArray(f.keywords) && f.keywords.length ? { keywords: f.keywords } : {}),
    ...(Array.isArray(f.keywordIds) && f.keywordIds.length ? { keywordIds: f.keywordIds } : {}),
    trigger: "schedule",
  };
}

/**
 * 주기를 켠 소유자 전체(가벼운 조회: id·주기만, 끝까지 페이지로 읽음). 앞 100명만 잘라 그 안에서 돌리면 101번째부터 영영 빠졌다(codex 배포 후 MED).
 * 시작·이어 가기가 같은 목록을 쓴다.
 */
async function enabledOwners(): Promise<{ ownerId: string; seoReauditDays: number | null }[]> {
  const out: { ownerId: string; seoReauditDays: number | null }[] = [];
  for (let cursor: string | undefined; ;) {
    const page = await prisma.setting.findMany({
      where: { seoReauditDays: { in: [...REAUDIT_DAYS] }, ...(cursor ? { ownerId: { gt: cursor } } : {}) },
      select: { ownerId: true, seoReauditDays: true }, orderBy: { ownerId: "asc" }, take: OWNER_PAGE,
    });
    out.push(...page);
    if (page.length < OWNER_PAGE || out.length >= OWNER_HARD_CAP) return out;
    cursor = page[page.length - 1].ownerId;
  }
}

async function startDue(now: Date, deadline: number, owners: { ownerId: string; seoReauditDays: number | null }[]) {
  const day = now.toISOString().slice(0, 10);
  const started: string[] = [], skipped: Record<string, number> = {};
  const skip = (why: string) => { skipped[why] = (skipped[why] ?? 0) + 1; };
  // 날마다 시작 소유자를 돌린다 — 순서를 고정하면 시간이 모자란 날 뒤쪽 소유자가 늘 굶는다(독립 검토 7차 MED).
  const shift = owners.length ? Math.floor(now.getTime() / 864e5) % owners.length : 0;
  for (const o of [...owners.slice(shift), ...owners.slice(0, shift)]) {
    // 앞 20개만 보면 21번째 도메인이 영영 빠졌다(codex 5차 MED) — 소유자 도메인 전체를 보고, 시간 예산이 끊는다.
    const domains = await prisma.domain.findMany({ where: { ownerId: o.ownerId }, select: { id: true }, orderBy: { createdAt: "asc" }, take: DOMAIN_SCAN_LIMIT });
    for (const d of domains) {
      // DB 확인도 시간 예산 안에서만 — 순회가 예산을 다 써서 이어 가기가 0회 도는 일이 없게(codex 배포 후 MED). 시작 소유자는 날마다 돌아간다.
      if (Date.now() >= deadline) { skip("time"); continue; }
      if (await prisma.seoAudit.count({ where: { domainId: d.id, status: "pending" } })) { skip("pending"); continue; }
      const last = await prisma.seoAudit.findFirst({
        where: { domainId: d.id, scope: { in: TEMPLATE_SCOPES }, status: { in: TEMPLATE_STATUSES } },
        orderBy: { createdAt: "desc" }, select: { createdAt: true, status: true, scope: true, frozenConfig: true },
      });
      if (!last) { skip("no_template"); continue; } // 한 번도 진단하지 않은 도메인은 사람이 먼저 돌린다
      if (now.getTime() - last.createdAt.getTime() < (o.seoReauditDays as number) * 864e5) { skip("not_due"); continue; }
      try {
        const input = reauditInput(d.id, last.frozenConfig, day);
        // 고른 순위 키워드가 그사이 지워졌으면 남은 것만 쓴다 — 하나라도 없으면 진단 전체가 거절돼 정기 재진단이 영영 멈췄다(독립 검토 MED).
        if (input.keywordIds) {
          const alive = new Set((await prisma.seoKeyword.findMany({ where: { id: { in: input.keywordIds }, domainId: d.id }, select: { id: true } })).map((k) => k.id));
          const kept = input.keywordIds.filter((id) => alive.has(id));
          // 전부 지워졌으면 건너뛴다 — 빼고 시작하면 자동 순위(다른 유료 동작)로 말없이 바뀐다(독립 검토 7차 MED).
          if (!kept.length) { skip("keywords_gone"); continue; }
          input.keywordIds = kept;
        }
        // 값싼 확인(DB)은 끝까지 훑고, 유료 진단 시작에만 시간 예산을 건다.
        if (Date.now() + PASS_BUDGET_MS >= deadline) { skip("time"); continue; }
        const r = await runAudit(o.ownerId, input, last.scope as AuditScope);
        if (!r.reused) started.push(r.data.id);
      } catch {
        skip("refused"); // 월 한도·예산·간격·공개 호스트 확인 실패 — 다음 실행에서 다시 본다
      }
    }
  }
  return { started, skipped };
}

/** 정기 재진단으로 만든 진행 중 진단만 유료 제출까지 이어 간다(사람이 화면을 연 것과 같은 processAudit). */
async function advanceScheduled(deadline: number, owners: { ownerId: string }[]) {
  // 지금도 주기를 켜 둔 소유자만 — '끔'으로 바꾸면 크론은 새 유료 제출을 멈춘다(이미 낸 작업 결과 수거는 resume-batch 가 계속, codex 5차 HIGH).
  const enabled = owners.map((s) => s.ownerId);
  if (!enabled.length) return { advanced: 0, passes: 0, errors: 0 };
  const audits = await prisma.seoAudit.findMany({
    where: { status: "pending", frozenConfig: { path: ["trigger"], equals: "schedule" }, domain: { ownerId: { in: enabled } } },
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
        const left = await prisma.seoAudit.findUnique({ where: { id: a.id }, select: { status: true } });
        if (left?.status !== "pending") break;
      } catch {
        errors++; // 예산 초과·벤더 대기·조회 오류 — 이 감사만 멈추고 다음 감사로(codex 5차 MED)
        break;
      }
    }
  }
  return { advanced: audits.length, passes, errors };
}

export async function runScheduledReaudits(now: Date = new Date()) {
  const begun = Date.now();
  // 시작은 앞쪽 절반 시간만 쓴다 — 시작이 예산을 다 써서 이어 가기가 0회 도는 일이 없게(독립 검토 MED).
  const owners = await enabledOwners();
  const start = await startDue(now, begun + START_BUDGET_MS, owners);
  const advance = await advanceScheduled(begun + HARD_CEILING_MS, owners);
  return { ...start, ...advance };
}
