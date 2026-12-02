import type { VendorEnvelope } from "@/lib/external/dataforseo";
import { checkpointSchema, type FrozenInput } from "./types";
import { difficultySchema, metricInput } from "./metric-contract";
import { metricRows, uniqueIssues } from "./metric-response";
export function difficultyRequest(input: FrozenInput) {
  return { path: "dataforseo_labs/google/bulk_keyword_difficulty/live", body: [metricInput(input)], units: input.units! };
}
export function parseDifficulty(response: VendorEnvelope, input: FrozenInput) {
  const {rows, issues} = metricRows(response, input, true);
  const difficulties = rows.map(r => {
    const parsed = difficultySchema.safeParse({keyword: r.keyword, difficulty: r.keyword_difficulty ?? null});
    // 명시적 null만 '공급사에 데이터 없음'이다. 항목 자체가 없으면(응답 형식 변경 등) 수집 문제로 남긴다.
    if (!parsed.success || r.keyword_difficulty === undefined) issues.push("missing_or_invalid_difficulty");
    else if (parsed.data.difficulty === null) issues.push("no_difficulty_data");
    return {keyword: String(r.keyword), difficulty: parsed.success ? parsed.data.difficulty : null};
  });
  return checkpointSchema.parse({difficulties, issues: uniqueIssues(issues)});
}
