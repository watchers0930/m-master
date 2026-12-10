// hooks/useFactCheckView.ts
// 콘텐츠 사실 관문 검사 결과(contents.fact_check) → 검토 화면 표시용 모델 (설계 content-fact-guard §3-3).
// 계약: types/content-fact-check.ts FactCheckResult. 판정(검토 대기 전환)은 서버(writer)가 한다 — 여기서는 '어디를 보라'만 만든다.
'use client';

import { useMemo } from 'react';
import type { FactCheckResult } from '@/types/content-fact-check';

export type FactCheckIssueKind = 'number' | 'not_supported' | 'forbidden_claims' | 'legal';
export type FactCheckIssue = { kind: FactCheckIssueKind; text: string; sentence: string };

export type FactCheckView =
  | { state: 'none' }                                  // 검사 기록 없음(옛 초안·사람 작성)
  | { state: 'failed' }                                // 검사기 예외(fail-closed) 또는 형식 불명
  | { state: 'checked'; issues: FactCheckIssue[]; total: number; warnings: FactCheckResult['warnings'] };

// 상한 없음: 검토자가 걸린 문장을 전부 봐야 승인할 수 있다. 길이는 접기(FactCheckNotice '더 보기')와 서버 용량 상한(fact-check 100,000자)이 막는다.

export function toFactCheckView(fc: FactCheckResult | null | undefined): FactCheckView {
  if (!fc) return { state: 'none' };
  // jsonb 라 런타임 형식은 보장되지 않는다 — 깨진 기록을 '문제 없음'으로 보이지 않게
  // 사실표가 깨져 있으면 기능 검사를 못 한 것 — 서버도 검토 대기로 둔다. '정상'으로 보이지 않게(codex MED-10).
  if (fc.error || !Array.isArray(fc.unsupported_numbers) || !Array.isArray(fc.forbidden_hits)
    || (Array.isArray(fc.warnings) && fc.warnings.includes('brand_facts_invalid'))) return { state: 'failed' };
  const issues: FactCheckIssue[] = [
    ...fc.forbidden_hits.map((h) => ({ kind: h.kind, text: h.text, sentence: h.sentence })),
    ...fc.unsupported_numbers.map((h) => ({ kind: 'number' as const, text: h.text, sentence: h.sentence })),
    ...(Array.isArray(fc.legal_claims) ? fc.legal_claims : []).map((h) => ({ kind: 'legal' as const, text: h.text, sentence: h.sentence })),
  ];
  return {
    state: 'checked',
    issues,
    total: issues.length,
    warnings: Array.isArray(fc.warnings) ? fc.warnings : [],
  };
}

export function useFactCheckView(fc: FactCheckResult | null | undefined): FactCheckView {
  return useMemo(() => toFactCheckView(fc), [fc]);
}
