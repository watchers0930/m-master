import type { GroupSummary, NextAction, QuestionRow, SourceRanking, Verdict } from "@/types/visibility-overview";
/** 목적격 조사: 마지막 한글 글자의 받침 유무로 을/를(한글이 아니면 '을'). */
const objectParticle = (word: string) => {
  const code = word.trim().charCodeAt(word.trim().length - 1) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 === 0 ? "를" : "을";
};
export function verdict(groups: GroupSummary[]): Verdict {
  const [brand, service, problem] = groups, notes: Verdict["notes"] = [];
  if (brand.mentionState === "excluded") notes.push({ code: "brand_excluded", text: "브랜드 질문은 질문에 브랜드 이름이 있어 언급 평가에서 제외했습니다. 인용으로 확인하세요." });
  if (!problem.mentionValid) notes.push({ code: "problem_unmeasured", text: "문제 해결형 질문은 유효한 언급 표본이 없어 판단하지 않았습니다." });
  if (groups.every((g) => !g.mentionValid)) return { code: "no_samples", sentence: "판단 보류 — 유효 표본 없음", notes };
  if (problem.mentionValid && !problem.mentioned && (brand.mentioned || service.mentioned)) {
    const names = [brand.mentioned && "브랜드", service.mentioned && "서비스 찾기"].filter(Boolean).join("·");
    return { code: "problem_zero", sentence: `문제 해결형 질문에서 언급 0 — 언급은 ${names} 질문에서만 확인`, notes };
  }
  if (groups.every((g) => !g.mentioned)) return { code: "all_zero", sentence: "측정된 질문에서 언급 0 — 질문별 빈 곳 확인", notes };
  return { code: "mixed", sentence: "질문 묶음별 차이를 확인", notes };
}
export function nextAction(rows: QuestionRow[], sources: SourceRanking): NextAction {
  if (!sources.itemCount || !rows.some((r) => r.totals.mentionValid)) return { code: "check_collection", sentence: "판단할 표본이 부족합니다. 수집 상태를 먼저 확인하세요.", question: null, host: null };
  const row = rows.find((r) => r.current && r.mentionState === "zero");
  if (!row) return { code: "improve_low_rate", sentence: "언급 0 질문이 없습니다. 언급률이 낮은 질문부터 살펴보세요.", question: null, host: null };
  const question = { id: row.id, query: row.query }, host = sources.hosts[0].host;
  if (host === "blog.naver.com") return { code: "write_blog", sentence: `AI가 가장 많이 인용한 출처는 네이버 블로그입니다. '${row.query}'${objectParticle(row.query)} 주제로 블로그 글을 검토하세요.`, question, host };
  return { code: "check_source", sentence: `AI가 가장 많이 인용한 출처는 ${host}입니다. 이 출처와 언급 0 질문 '${row.query}'${objectParticle(row.query)} 함께 확인하세요.`, question, host };
}
