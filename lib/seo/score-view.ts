import type { AuditMode, AuditScope, ScoreComparability, ScoreVersion, ScoreView } from "@/types/seo";

export const COVERAGE_MIN = 0.9;

/** 표시값이 실제 판정 경계를 넘어 보이지 않도록 내림한다. */
export function coveragePercent(coverage: number | null): number | null {
  return coverage === null || !Number.isFinite(coverage) ? null : Math.floor(Math.max(0, Math.min(1, coverage)) * 100);
}

export function scoreView(score: number | null, coverage: number | null, version: ScoreVersion): ScoreView {
  if (score === null || coverage === null || !Number.isFinite(score) || !Number.isFinite(coverage) || coverage < COVERAGE_MIN) {
    return { kind: "insufficient", coverage, version };
  }
  return { kind: "score", score, coverage, version };
}

type ComparableAudit = { score: number | null; coverage: number | null; version: ScoreVersion; scope: AuditScope; mode: AuditMode | null; paths: string[] | null };

export function comparability(prev: ComparableAudit, next: ComparableAudit): ScoreComparability {
  const reasons: ScoreComparability["reasons"] = [];
  if (prev.version !== next.version) reasons.push("version_changed");
  if (prev.scope !== next.scope) reasons.push("scope_changed");
  if (prev.mode !== next.mode || JSON.stringify([...(prev.paths ?? [])].sort()) !== JSON.stringify([...(next.paths ?? [])].sort())) reasons.push("pages_changed");
  if (scoreView(next.score, next.coverage, next.version).kind === "insufficient") reasons.push("insufficient");
  return { comparable: reasons.length === 0, reasons };
}
