// lib/topics/mix.ts — 추천 상위(화면 TOP 5)에 근거 종류를 섞는다. 12-10 운영 확인: AI가 'AI 답변 미노출' 질문에 점수를 몰아
// 검색량 2,270·1,150 실검색어 주제가 6·7위로 밀려 추천 창(TOP 5)에 안 보였다. 블로그의 목적(네이버 검색 노출)에 가장 직접적인
// 근거가 실검색어이므로 상위 5위 안에 최소 2개를 둔다. 점수를 새로 만들지 않고 상위권 공백 질문과 실검색어 주제의 점수를 맞바꾼다.
// 전략 과제(우선순위로 먼저 정렬)는 건드리지 않는다.
import type { Candidate } from './candidates';
import type { RecommendedTopic } from './recommend';

export const TOP_VISIBLE = 5;
export const MIN_SEO_IN_TOP = 2;

export function ensureEvidenceMix(items: RecommendedTopic[], candidates: Candidate[]): RecommendedTopic[] {
  const cand = (i: RecommendedTopic) => candidates[(i.candidateIndex ?? 0) - 1];
  const isSeo = (i: RecommendedTopic) => cand(i)?.signal === 'seo_keyword';
  const isStrategy = (i: RecommendedTopic) => !!cand(i)?.strategy;
  const out = items.map(i => ({ ...i }));
  for (let guard = 0; guard < TOP_VISIBLE; guard++) {
    // 전략 과제는 우선순위로 먼저 정렬되므로, 남은 자리를 점수순으로 본다(recommend 최종 정렬과 같은 기준)
    const ranked = [...out].sort((a, b) => Number(isStrategy(b)) - Number(isStrategy(a)) || b.score - a.score);
    const top = ranked.slice(0, TOP_VISIBLE);
    if (top.filter(isSeo).length >= MIN_SEO_IN_TOP) break;
    const promote = ranked.slice(TOP_VISIBLE).find(isSeo);
    const demote = [...top].reverse().find(i => !isSeo(i) && !isStrategy(i));
    if (!promote || !demote) break;
    [promote.score, demote.score] = [demote.score, promote.score];
    // 동점이면 맞바꿔도 순서가 안 바뀐다 — 아주 작은 차이만 둔다(점수 범위 0~100 유지)
    if (promote.score === demote.score) { if (promote.score < 100) promote.score += 0.001; else demote.score -= 0.001; }
  }
  return out;
}
