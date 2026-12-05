import { brandFactsSchema } from '@/schemas/brand-facts';
import type { BrandFacts } from '@/types/content-fact-check';

/** Design §3-2 initial data. Explicitly scoped to VESTRA, never to another tenant. */
export const VESTRA_BRAND_FACTS: Required<BrandFacts> = {
  capabilities: [
    { text: '등기부 권리분석: 압류·가압류·가처분·가등기·채권최고액 합계/시세 비율·말소 패턴·소유자 대조·신탁·임차권등기', source: 'vestra lib/safety-diagnosis.ts (설계서 2026-12-04 확인)', verifiedAt: '2026-12-04' },
    { text: '계약서 검토', source: 'vestra /contract (설계서 2026-12-04 확인)', verifiedAt: '2026-12-04' },
    { text: '전세보호', source: 'vestra /jeonse (설계서 2026-12-04 확인)', verifiedAt: '2026-12-04' },
  ],
  // 지원하지 않는 기능은 '낱말 묶음'이다: 브랜드 문단(브랜드명·자사 서비스 화법이 있는 문단, 인스타·페북은 전체) 어디에든 모든 낱말이 있으면 검토 대기.
  // 정보 설명(세금 체납 확인 방법)은 브랜드 문단이 아니면 걸리지 않는다(설계 §3-3, 12-04 대장 승인).
  not_supported: [
    { text: '체납 조회', source: 'vestra 운영 코드 4eac715d: 세금 체납은 안내 문구만(lib/safety-diagnosis.ts:268-279), 조회 기능 없음', verifiedAt: '2026-12-04' },
    { text: '체납 분석', source: 'vestra 운영 코드 4eac715d: 체납 입력값 미연결(lib/fraud-risk-model.ts:163)', verifiedAt: '2026-12-04' },
    { text: '체납 감시', source: 'vestra 운영 코드 4eac715d: 등기 감시만, 체납 감시 없음', verifiedAt: '2026-12-04' },
    { text: '체납 모니터링', source: 'vestra 운영 코드 4eac715d: 등기 감시만, 체납 감시 없음', verifiedAt: '2026-12-04' },
  ],
  forbidden_claims: [
    { text: '근거 없는 피해 통계', source: '콘텐츠 사실 관문 설계서 §3-2', verifiedAt: '2026-12-04' },
  ],
};

/** Names that make a paragraph a claim about the brand itself. */
export function brandNames(guide: Record<string, unknown>): string[] {
  const name = typeof guide.company_name === 'string' ? guide.company_name.trim() : '';
  const lower = name.toLowerCase();
  return [...new Set([name, ...(['vestra', '베스트라'].includes(lower) ? ['VESTRA', '베스트라'] : [])].filter(Boolean))];
}

export function readBrandFacts(guide: Record<string, unknown>): {
  facts: BrandFacts; warning?: 'brand_facts_missing' | 'brand_facts_invalid';
} {
  const parsed = brandFactsSchema.safeParse(guide);
  if (!parsed.success) return { facts: {}, warning: 'brand_facts_invalid' };
  const name = typeof guide.company_name === 'string' ? guide.company_name.trim().toLowerCase() : '';
  const defaults = ['vestra', '베스트라'].includes(name) ? VESTRA_BRAND_FACTS : {};
  const facts = { ...defaults, ...parsed.data };
  return { facts, ...(!Object.values(facts).some(items => items?.length) ? { warning: 'brand_facts_missing' as const } : {}) };
}

/** Only affirmative fact text is numeric evidence; dates, sources and prohibited text are not. */
export function brandFactEvidence(facts: BrandFacts): string {
  return (facts.capabilities ?? []).map(item => item.text).join('\n');
}
