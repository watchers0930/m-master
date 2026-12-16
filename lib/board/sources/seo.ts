// lib/board/sources/seo.ts — SEO 진단 근거 → 보드 항목(순수, DB·외부 호출 없음). 최신 기술 진단의 fail·warning·unknown 체크만 항목이 된다.
// 7일 넘은 진단은 stale. 점수·판정률 표시는 lib/seo/score-view.ts(단일 출처)를 쓴다. 문구는 서버가 만들고 화면은 텍스트로만 보인다.
import type { ActionAvailability, BoardItem, Evidence, Observation, SettingRow } from "@/types/board";
import type { CheckStatus, SeoCheckResult } from "@/types/seo";
import { coveragePercent } from "@/lib/seo/score-view";
import { seoKey } from "../item-key";

export const SEO_STALE_DAYS = 7;
export type SeoAuditRow = {
  id: string; scope: string; mode: string | null; status: string; scoreVersion: string; coverage: number | null;
  checks: unknown; createdAt: Date; completedAt: Date | null; frozenConfig: unknown;
};
export type ReauditState = { pending: boolean; costReason: string | null; planReason: string | null };

/** 직접 확인 항목의 기준(현재 → 제안의 '제안'). 그 밖은 공급자 권고문을 쓴다. */
const STANDARD: Record<string, string> = {
  https_redirect: "HTTP 요청이 같은 호스트 HTTPS로 301/308 이동(경로·쿼리 보존)",
  robots_allowed: "진단 대상 경로가 robots.txt에서 허용됨",
  indexability: "meta robots·X-Robots-Tag에 noindex 없음",
  heading_structure: "h1 → h2 → h3 순서로 수준 건너뛰기 없음",
  internal_links: "확인한 내부 링크가 모두 2xx로 열림",
  structured_data: "JSON-LD·microdata 구문 오류 없음",
};
const STATUS_TEXT: Record<CheckStatus, string> = { pass: "통과", warning: "주의", fail: "실패", unknown: "근거 부족", not_applicable: "해당 없음" };
const clip = (s: unknown, n = 300) => (typeof s === "string" ? s.slice(0, n) : "");

export function auditChecks(audit: Pick<SeoAuditRow, "checks">): SeoCheckResult[] {
  return Array.isArray(audit.checks) ? (audit.checks as SeoCheckResult[]).filter((c) => c && typeof c.key === "string") : [];
}
export const observedAt = (a: Pick<SeoAuditRow, "completedAt" | "createdAt">) => (a.completedAt ?? a.createdAt).toISOString();
export const isStale = (a: Pick<SeoAuditRow, "completedAt" | "createdAt">, now: Date) =>
  now.getTime() - (a.completedAt ?? a.createdAt).getTime() > SEO_STALE_DAYS * 864e5;

/** 실행 전 관측(ActionReview.baseline) — 같은 체크의 판정·판정률·점수 기준. */
export function checkObservation(audit: SeoAuditRow, check: SeoCheckResult | undefined): Observation {
  return {
    refId: audit.id, observedAt: observedAt(audit), value: check ? clip(check.detail) || null : null,
    status: check?.status ?? null, coverage: audit.coverage, version: audit.scoreVersion,
  };
}

export function checkEvidence(domainHost: string, audit: SeoAuditRow, check: SeoCheckResult, now: Date): Evidence {
  const direct = check.observations?.find((o) => o.source === "direct");
  return {
    source: "seo_audit", refId: audit.id, target: clip(check.affectedUrls?.[0] ?? domainHost, 2048) || domainHost,
    observedAt: observedAt(audit),
    state: isStale(audit, now) ? "stale" : check.status === "unknown" ? "unknown" : audit.status === "partial" ? "partial" : "observed",
    summary: clip(check.detail) || `${check.label}: ${STATUS_TEXT[check.status] ?? check.status}`,
    values: {
      판정: STATUS_TEXT[check.status] ?? check.status, 출처: check.source === "direct" ? "직접 확인" : "공급자", 충돌: check.conflict ?? false,
      평가표본: check.evaluatedSamples ?? null, 실패표본: check.failedSamples ?? null, 미확인표본: check.unknownSamples ?? null,
      판정률: coveragePercent(audit.coverage) === null ? null : `${coveragePercent(audit.coverage)}%`, 점수기준: audit.scoreVersion,
      직접확인사유: direct?.reason ?? null, 응답코드: direct?.httpStatus ?? null,
    },
  };
}

export function checkSetting(check: SeoCheckResult): SettingRow {
  return {
    label: check.label, current: clip(check.detail) || STATUS_TEXT[check.status] || null,
    proposed: STANDARD[check.key] ?? check.recommendation ?? null, unknown: check.status === "unknown",
  };
}

function reauditAvailability(state: ReauditState): ActionAvailability {
  const blockedReason = state.pending ? "진행 중인 진단이 있습니다" : state.planReason ?? state.costReason;
  return { type: "seo_reaudit", available: !blockedReason, blockedReason: blockedReason ?? null };
}

/** 최신 기술 진단 → 항목(fail·warning·unknown). 순서는 심각도 → 체크 키. */
export function seoItems(domain: { id: string; url: string }, audit: SeoAuditRow, reaudit: ReauditState, now: Date): BoardItem[] {
  const order = { fail: 0, warning: 1, unknown: 2 } as const;
  return auditChecks(audit)
    .filter((c): c is SeoCheckResult & { status: keyof typeof order } => c.status in order)
    .sort((a, b) => order[a.status] - order[b.status] || a.key.localeCompare(b.key))
    .map((check) => ({
      key: seoKey(domain.id, check.key), kind: "seo_check", title: check.label, severity: check.status,
      evidence: [checkEvidence(domain.url, audit, check, now)], settings: [checkSetting(check)],
      actions: [reauditAvailability(reaudit), {
        type: "manual", available: true, blockedReason: null,
        manualSteps: [clip(check.recommendation) || "사이트 설정을 확인하세요.", "사이트를 고친 뒤 '같은 설정으로 재진단'으로 다시 확인합니다(유료)."],
        recheck: null,
      }],
      latest: null,
    }));
}
