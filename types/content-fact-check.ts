/** Persisted contents.fact_check and API fact_check contract (snake_case). */
export interface FactCheckHit {
  text: string;
  sentence: string;
}

export interface FactCheckResult {
  unsupported_numbers: FactCheckHit[];
  forbidden_hits: (FactCheckHit & { kind: 'not_supported' | 'forbidden_claims' })[];
  warnings: ('brand_facts_missing' | 'brand_facts_invalid')[];
  error: 'fact_check_failed' | null;
  /** 생성 때 근거 자료의 숫자 키(수정 재검사용). 옛 기록에는 없다. */
  supported_keys?: string[];
  /** 생성 때 카드 이미지에 그린 글(수정 재검사용). */
  image_text?: string;
  /** 법률·제도 설명 문장 — 맞고 틀림은 판정하지 않고 사람이 법령 원문과 대조한다(lib/content/legal-claims.ts). */
  legal_claims?: FactCheckHit[];
  /** 법률 문장을 법률 사실표와 대조한 결과(AI, 표시 전용) — version=대조 입력(문장·사실표·모델) 해시. 수정 재검사 때 사라진다. */
  legal_review?: LegalReview;
  /** 법률 대조 진행 중 표시(동시 요청 방지) */
  legal_review_pending?: { version: string; started_at: string };
}

export interface LegalReviewItem {
  sentence: string;
  verdict: 'conflict' | 'not_covered';
  fact_ids: string[];
  reason: string;
  fix: string;
}

export interface LegalReview {
  version: string;
  model: string;
  checked_at: string;
  /** 대조한 법률 문장 수(일치한 문장은 items 에 없다) */
  checked: number;
  items: LegalReviewItem[];
}

export interface BrandFact {
  text: string;
  source: string;
  verifiedAt: string;
}

export interface BrandFacts {
  capabilities?: BrandFact[];
  not_supported?: BrandFact[];
  forbidden_claims?: BrandFact[];
}
