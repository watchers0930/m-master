// lib/seo/direct/merge.ts — 직접 확인 판정과 공급자(DataForSEO) 판정을 병합한다(순수 함수). 병합 규칙 정본은 설계서 §2.2.
// - 직접값이 판정 가능(pass·fail·warning·not_applicable)하면 직접값, 직접값이 unknown 이고 공급자값이 판정 가능하면 공급자값(source provider).
// - 둘 다 판정 가능한데 다르면 conflict=true, 두 관측을 모두 남긴다. 도메인 단위 extendedStatus 실패도 공급자 판정에 이미 들어 있어 같은 규칙.
// - 직접 확인이 없는 진단(과거 행·직접 작업 미예약)은 공급자 판정에 출처만 붙인다.
import type { CheckObservation, CheckStatus, SeoCheckResult } from "@/types/seo";
import type { EvaluatedChecks } from "../checks";
import type { DirectJudgement } from "./judge";

const decided = (s: CheckStatus) => s !== "unknown";

function providerObservation(check: SeoCheckResult, observedAt: string | null): CheckObservation {
  return {
    source: "provider", status: check.status, url: check.affectedUrls[0] ?? null, observedAt, httpStatus: null, reason: null,
    detail: { evaluated: check.evaluatedSamples, failed: check.failedSamples },
  };
}

export function mergeChecks(provider: EvaluatedChecks, direct: DirectJudgement[] | null, providerObservedAt: string | null): EvaluatedChecks {
  const coefficients = { ...provider.coefficients };
  const checks = provider.checks.map((check): SeoCheckResult => {
    const d = direct?.find((j) => j.key === check.key);
    if (!d) return { ...check, source: "provider" };
    const observations = [d.observation, providerObservation(check, providerObservedAt)];
    const conflict = decided(d.status) && decided(check.status) && d.status !== check.status;
    const extra = { observations, conflict, ...(d.sample ? { sample: d.sample } : {}), ...(d.note ? { note: d.note } : {}) };
    if (!decided(d.status) && decided(check.status))
      return { ...check, ...extra, source: "provider", unknownSamples: d.unknownSamples };
    if (d.factor === null) delete coefficients[check.key];
    else coefficients[check.key] = d.factor;
    return {
      ...check,
      ...extra,
      source: "direct",
      status: d.status,
      detail: conflict ? `${d.detail} (공급자 판정과 다릅니다 — 직접 확인을 우선했습니다.)` : d.detail,
      evaluatedSamples: d.evaluatedSamples,
      failedSamples: d.failedSamples,
      unknownSamples: d.unknownSamples,
      affectedUrls: d.affectedUrls,
      recommendation: d.status === "fail" || d.status === "warning" ? `${check.label} 항목을 확인하세요.` : null,
    };
  });
  return { checks, coefficients };
}
