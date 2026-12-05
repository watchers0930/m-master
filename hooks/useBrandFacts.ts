// hooks/useBrandFacts.ts
// 브랜드 사실표(brand_guide.capabilities·not_supported·forbidden_claims) 편집 상태 (설계 content-fact-guard §3-2).
// 항목 계약: types/content-fact-check.ts BrandFact { text, source, verifiedAt('YYYY-MM-DD') } — 광고 검사기 표준과 같은 근거·확인일 형식.
// 여기 검사는 입력 안내용일 뿐 — 최종 판정은 서버 zod(schemas/brand-facts.ts). 한도는 그 스키마와 같게 둔다.
'use client';

import { useState } from 'react';
import type { BrandFact } from '@/types/content-fact-check';

export type { BrandFact };
export type BrandFactKey = 'capabilities' | 'not_supported' | 'forbidden_claims';
export type BrandFacts = Record<BrandFactKey, BrandFact[]>;

export const BRAND_FACT_KEYS: readonly BrandFactKey[] = ['capabilities', 'not_supported', 'forbidden_claims'];
export const FACT_MAX_ITEMS = 100;
export const FACT_TEXT_MAX = 200;
export const FACT_SOURCE_MAX = 1000;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 서버 스키마를 통과할 항목인가 (화면 경고·저장 전 차단용) */
export function isValidFact(f: BrandFact): boolean {
  const text = f.text.trim();
  const source = f.source.trim();
  return text.length > 0 && text.length <= FACT_TEXT_MAX && source.length > 0 && source.length <= FACT_SOURCE_MAX && DATE_RE.test(f.verifiedAt);
}

export function countInvalidFacts(facts: BrandFacts): number {
  return BRAND_FACT_KEYS.reduce((n, k) => n + facts[k].filter((f) => !isValidFact(f)).length, 0);
}

/**
 * 서버에서 받은 brand_guide 의 사실표 칸 → 편집 상태.
 * 형식이 어긋난 항목(근거·확인일 누락 등)도 버리지 않고 보여 준다 — 조용히 지우면 저장 한 번에 사라진다.
 */
export function readBrandFacts(bg: Record<string, unknown>): BrandFacts {
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const read = (v: unknown): BrandFact[] => {
    if (!Array.isArray(v)) return [];
    return v.flatMap((it): BrandFact[] => {
      if (typeof it === 'string') return it.trim() ? [{ text: it, source: '', verifiedAt: '' }] : [];
      if (!it || typeof it !== 'object') return [];
      const o = it as Record<string, unknown>;
      return str(o.text).trim() ? [{ text: str(o.text), source: str(o.source), verifiedAt: str(o.verifiedAt) }] : [];
    });
  };
  return { capabilities: read(bg.capabilities), not_supported: read(bg.not_supported), forbidden_claims: read(bg.forbidden_claims) };
}

const EMPTY: BrandFact = { text: '', source: '', verifiedAt: '' };

/** 한 목록의 '추가' 입력 상태. 목록 자체는 부모 상태가 단일 출처(onChange 로 새 목록을 넘긴다). */
export function useBrandFactDraft(list: BrandFact[], onChange: (next: BrandFact[]) => void) {
  const [draft, setDraft] = useState<BrandFact>(EMPTY);
  const [error, setError] = useState<string | null>(null);

  const set = (k: keyof BrandFact, v: string) => { setDraft((d) => ({ ...d, [k]: v })); setError(null); };

  const add = () => {
    const item: BrandFact = { text: draft.text.trim(), source: draft.source.trim(), verifiedAt: draft.verifiedAt };
    if (!item.text) return setError('내용을 입력하세요');
    if (!item.source) return setError('근거(출처)를 입력하세요 — 근거 없는 사실은 검사 기준이 될 수 없습니다');
    if (!DATE_RE.test(item.verifiedAt)) return setError('근거를 확인한 날짜를 입력하세요');
    if (!isValidFact(item)) return setError(`내용은 ${FACT_TEXT_MAX}자, 근거는 ${FACT_SOURCE_MAX}자 이하`);
    if (list.length >= FACT_MAX_ITEMS) return setError(`항목은 최대 ${FACT_MAX_ITEMS}개`);
    if (list.some((f) => f.text.trim() === item.text)) return setError('이미 있는 항목입니다');
    onChange([...list, item]);
    setDraft(EMPTY);
  };

  const remove = (idx: number) => onChange(list.filter((_, i) => i !== idx));

  return { draft, set, add, remove, error };
}

/**
 * 설정 화면용 사실표 상태(불러오기·저장 전 검사·병합)를 한곳에 둔다 — 화면은 표시와 호출만 한다(단일 책임).
 * facts 가 null 이면 아직 불러오지 않은 것: 저장하면 서버 값을 빈 표로 덮어쓰므로 저장을 막는다.
 */
export function useBrandFactsState() {
  const [facts, setFacts] = useState<BrandFacts | null>(null);
  const load = (guide: Record<string, unknown>) => setFacts(readBrandFacts(guide));
  const saveError = (): string | null => {
    if (!facts) return '브랜드 사실표를 아직 불러오지 못했습니다.';
    return countInvalidFacts(facts) > 0 ? '브랜드 사실표에 근거·확인일이 빠진 항목이 있습니다. 고친 뒤 저장하세요.' : null;
  };
  const mergeInto = <T extends Record<string, unknown>>(guide: T): T & BrandFacts => ({ ...guide, ...(facts as BrandFacts) });
  return { facts, setFacts, load, saveError, mergeInto };
}
