// lib/seo/score.ts — 기술 점수·판정률(coverage) 계산. 계산식은 v1 과 같고, v2 = 직접 확인(lib/seo/direct)을 포함한 판정 규칙.
// 표시 정책(판정률 90% 미만이면 점수 숫자를 보이지 않음)은 lib/seo/score-view.ts 가 유일한 판정 지점이다.
import type { ScoreVersion, SeoCheckResult } from "@/types/seo";
export { COVERAGE_MIN } from "./score-view";
export const SCORE_VERSION: ScoreVersion = "v2";
export function technicalScore(
  checks: SeoCheckResult[],
  coefficients: Record<string, number> = {},
) {
  let evaluated = 0,
    quality = 0,
    na = 0;
  for (const check of checks) {
    if (check.status === "not_applicable") {
      na += check.weight;
      continue;
    }
    if (check.status === "unknown") continue;
    evaluated += check.weight;
    quality +=
      check.weight *
      (coefficients[check.key] ??
        (check.status === "pass" ? 1 : check.status === "warning" ? 0.5 : 0));
  }
  return {
    technicalScore: evaluated ? Math.round((100 * quality) / evaluated) : null,
    coverage: 100 - na > 0 ? evaluated / (100 - na) : 0,
    scoreVersion: SCORE_VERSION,
  };
}
