// lib/topics/candidates.ts — 주제 후보(근거 있는 것만). 12-10 근본 수정:
// 예전에는 시즌·업종·서비스 이름에 '완벽 가이드·트렌드와 핵심 전략 총정리' 같은 틀 문구를 붙여 후보를 채웠고, 11-22 주간 주제 7개가
// 전부 그런 틀 문구였다(예: '연말 마케팅 등기부등본 권리분석') → 검토 대기 55건 일괄 반려. 이제 후보는 근거가 있는 것만 받는다:
// AI 답변 공백 질문(visibility-gap.ts) · 실검색어(seo-candidates.ts) · 컨설팅 전략 과제(strategy-candidates.ts, service.ts 가 합침).
// 후보가 7개보다 적으면 틀 문구로 채우지 않고 적은 대로 둔다(부족 사유는 service.ts 가 기록).
import type { VisibilityGapEvidence } from './visibility-gap';

export type CandidateSignal = 'ai_visibility_gap' | 'seo_keyword' | 'strategy'
  // 예전 저장 기록 호환용(더 이상 만들지 않음)
  | 'season' | 'core' | 'ga4_popular' | 'gap';

export interface SeoEvidence {
  keyword: string;
  searchVolume: number;
  engine: 'naver' | 'google';
  auditId: string;
}

export interface Candidate {
  candidateId?: string;
  strategy?: { reportId: string; actionId: string; priority: 'P0' | 'P1' | 'P2'; evidenceIds: string[] };
  strategyContext?: import('@/lib/content/strategy-context').StrategyContext;
  topic: string; // 80자 이내
  signal: CandidateSignal;
  weight: number; // 1~10
  factors?: VisibilityGapEvidence;
  seo?: SeoEvidence;
}

export interface BusinessContext {
  industry?: string;
  coreKeywords?: string[];
  services?: string[];
  companyName?: string;
}

function normalizeForMatch(s: string): string {
  return s.replace(/\s+/g, '').toLowerCase();
}

/** 이미 쓴 주제와 같거나 거의 같은 후보는 뺀다(짧은 쪽이 긴 쪽에 70% 이상 포함). */
export function isDuplicate(candidate: string, published: string[]): boolean {
  const c = normalizeForMatch(candidate);
  if (!c) return true;
  for (const p of published) {
    const pn = normalizeForMatch(p);
    if (!pn) continue;
    if (pn === c) return true;
    const [shorter, longer] = pn.length <= c.length ? [pn, c] : [c, pn];
    if (shorter.length >= 4 && longer.includes(shorter) && shorter.length / longer.length >= 0.7) return true;
  }
  return false;
}

export interface BuildCandidatesInput {
  publishedTopics: string[];
  /** 승인된(게시 포함) 기존 글이 겨냥한 검색어·제목 — 검색어가 같거나 제목에 그대로 들어 있으면 그 검색어 주제는 다시 추천하지 않는다 */
  usedKeywords?: string[];
  visibilityGaps?: Candidate[];
  seoKeywords?: Candidate[];
}

/** AI 답변 공백 → 실검색어 순(같은 가중치면 공백 질문이 앞). 이미 쓴 주제·서로 겹치는 후보는 뺀다. 최대 20개. */
export function buildCandidates(input: BuildCandidatesInput): Candidate[] {
  const seen = new Set<string>();
  const used = new Set((input.usedKeywords ?? []).map(normalizeForMatch).filter(Boolean));
  const out: Candidate[] = [];
  for (const c of [...(input.visibilityGaps ?? []), ...(input.seoKeywords ?? [])]) {
    const topic = c.topic.trim().slice(0, 80);
    const key = normalizeForMatch(topic);
    if (!topic || seen.has(key) || isDuplicate(topic, input.publishedTopics)) continue;
    if (c.seo) {
      const kw = normalizeForMatch(c.seo.keyword);
      if (used.has(kw) || [...used].some(u => u.length > kw.length && u.includes(kw))) continue;
    }
    seen.add(key);
    out.push({ ...c, topic });
    if (out.length === 20) break;
  }
  return out;
}
