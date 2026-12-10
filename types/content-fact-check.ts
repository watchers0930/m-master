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
