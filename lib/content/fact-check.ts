import { extractNumbers, normalizeNumericText } from './fact-numbers';
import { brandFactEvidence, brandNames, readBrandFacts } from '@/lib/settings/brand-facts';
import { legalFactEvidence, legalFactsFor } from './legal-facts';
import { factCheckResultSchema } from '@/schemas/content-fact-check';
import type { FactCheckResult } from '@/types/content-fact-check';
import { findLegalClaims } from './legal-claims';

export interface FactCheckInput {
  text: string;
  evidence: string;
  brandGuide: Record<string, unknown>;
  topic: string;
  keywords?: string[];
  /** 브랜드 계정의 짧은 글(인스타·페이스북)은 이름이 없어도 전체가 브랜드 발화다. */
  brandVoice?: boolean;
  /** 생성 때 근거 자료에서 나온 숫자 키 — 수정 후 재검사가 생성 때와 같은 기준을 쓰게 한다(codex HIGH-4·5). */
  supportedKeys?: string[];
  /** 카드 이미지에 그려진 글 — 캡션에는 없지만 독자가 보는 주장이다(codex 2차 HIGH-3). */
  imageText?: string;
  /** 저장된 태그(AI가 만든 것일 수 있음) — 숫자·금지 주장 검사 대상이다(codex 2차 HIGH-4). 문장이 아니라 낱말 목록이라 법률 문장
   *  추출에서는 뺀다(12-10: 태그를 이은 줄이 법률 문장으로 잡혀 대조 AI 에 넘어갔다). */
  tags?: string[];
}

export const SUPPORTED_KEYS_MAX = 2000;
export const IMAGE_TEXT_MAX = 20000;

const BRAND_VOICE_CHANNELS = new Set(['instagram', 'facebook']);
export const isBrandVoiceChannel = (channel: string) => BRAND_VOICE_CHANNELS.has(channel);
// 이름 없이 서비스가 하는 일로 말하는 화법 — 이런 문단의 기능 주장도 브랜드 주장이다.
// 자기 서비스를 가리키는 말(우리 앱·자사 서비스·우리의 서비스, codex 3·4차)도 같은 화법이다.
const SERVICE_VOICE = /드립니다|드려요|드릴게요|저희|당사|자사|본사|(?:우리|이|해당|본|저희|자사|당사)(?:의)? ?(?:서비스|앱|어플|애플리케이션|플랫폼|솔루션|프로그램|시스템)|제공합니다|제공해/u;

export const FACT_CHECK_FAILED: FactCheckResult = { unsupported_numbers: [], forbidden_hits: [], warnings: [], error: 'fact_check_failed' };
const CARD_IMAGE = /\/uploads\/card-images\//u;
/**
 * 카드 이미지가 남아 있으면 생성 때 보존한 카드 글. 카드가 없으면 undefined, 카드는 있는데 글 기록이 없으면 null
 * (검사할 수 없으므로 호출부가 검토 대기로 보낸다). 수정 재검사·카페 파생이 같은 판정을 쓴다(codex 4차 MED-4).
 */
export function savedCardText(imageUrls: string[] | null | undefined, factCheck: unknown): string | undefined | null {
  if (!(imageUrls ?? []).some(url => CARD_IMAGE.test(url))) return undefined;
  const saved = factCheckResultSchema.safeParse(factCheck);
  return saved.success && saved.data.image_text ? saved.data.image_text : null;
}

/**
 * 파생 글(채널 변환·카페 파생)의 근거: 사람이 승인한 원본 본문 + 원본 생성 때 저장한 근거 숫자.
 * 원본 제목·태그는 근거가 아니라 파생 글에 그대로 실리는 검사 대상이다(codex 5차 HIGH-3·MED-4).
 */
export function derivedFactInput(parent: { textBody: string | null; reviewStatus: string; factCheck: unknown }) {
  const saved = factCheckResultSchema.safeParse(parent.factCheck);
  return { evidence: parent.reviewStatus === 'approved' ? parent.textBody ?? '' : '', topic: '', keywords: [] as string[],
    supportedKeys: saved.success ? saved.data.supported_keys ?? [] : [] };
}

export function requiresFactReview(result: FactCheckResult): boolean {
  return !!result.error || result.unsupported_numbers.length > 0 || result.forbidden_hits.length > 0
    || (result.legal_claims?.length ?? 0) > 0 // 법률 설명은 AI 검수 점수로 못 거른다(12-11 초안 법률 92점) — 사람이 본다
    || result.warnings.includes('brand_facts_invalid');
}

/** Deterministic guard. Missing evidence never becomes an AI assurance of truth. */
export function checkContentFacts(input: FactCheckInput): FactCheckResult {
  try {
    const { facts, warning } = readBrandFacts(input.brandGuide);
    const result: FactCheckResult = { unsupported_numbers: [], forbidden_hits: [], warnings: warning ? [warning] : [], error: null };
    // 생성 요청의 주제·키워드는 사람이 준 근거다. 사실표는 수정 때 최신 값을 다시 읽으므로 저장하지 않는다.
    const evidenceKeys = extractNumbers([input.evidence, input.topic, ...(input.keywords ?? [])].join('\n')).map(item => item.key);
    const keys = [...new Set([...evidenceKeys, ...(input.supportedKeys ?? [])])];
    // 법률 사실표의 조문 번호·기간·금액도 근거다(조문 원문 대조본, legal-facts.ts).
    const factEvidence = [brandFactEvidence(facts), legalFactEvidence(legalFactsFor(input.brandGuide))].join('\n');
    const supported = new Set([...keys, ...extractNumbers(factEvidence).map(item => item.key)]);
    // 상한 초과는 검토 대기.
    if (keys.length > SUPPORTED_KEYS_MAX) return { ...result, error: 'fact_check_failed' };
    result.supported_keys = keys;
    const names = brandNames(input.brandGuide).map(normalize).filter(Boolean);
    // 금지 주장은 문구 그대로, 미지원 기능은 낱말 묶음(브랜드 문단 안에서만) — 설계 §3-3.
    const claims = (facts.forbidden_claims ?? []).map(item => ({ text: item.text, normalized: normalize(item.text) }));
    const unsupportedFeatures = (facts.not_supported ?? []).map(item => ({
      text: item.text, tokens: item.text.split(/[\s·,/]+/u).map(normalize).filter(Boolean),
    })).filter(item => item.tokens.length);
    let contextChars = 0;
    const record = (sentence: string) => { contextChars += sentence.length; return contextChars > 100000; };
    if (typeof input.text !== 'string') throw new TypeError('text');
    if ((input.imageText?.length ?? 0) > IMAGE_TEXT_MAX) return { ...result, error: 'fact_check_failed' };
    if (input.imageText) result.image_text = input.imageText;
    // 제목과 카드 글도 독자가 보는 주장이다 — 본문과 같은 규칙으로 검사한다(codex 2차 HIGH-3·4).
    const tagLine = (input.tags ?? []).join(' ');
    const text = normalizeNumericText([input.topic, input.text, tagLine, input.imageText ?? ''].join('\n\n'));
    // 문단 = 빈 줄로 나뉜 덩어리. 줄바꿈 하나로는 브랜드 문맥이 끊기지 않는다(codex HIGH-3).
    for (const paragraph of text.split(/\n[ \t]*\n/u).filter(item => item.trim())) {
      const brandParagraph = !!input.brandVoice || SERVICE_VOICE.test(paragraph)
        || names.some(name => normalize(paragraph).includes(name));
      // 숫자는 줄 단위 문장으로 짧은 맥락을 남긴다(소수점은 문장 안에 머문다).
      for (const sentence of paragraph.split(/\n+|(?<=[!?。])\s*|(?<=\.)\s+/u).filter(item => item.trim())) {
        for (const number of extractNumbers(sentence)) {
          if (supported.has(number.key)) continue;
          // Repeated hits in one huge sentence must not create a quadratic JSON payload.
          if (record(sentence)) return { ...result, error: 'fact_check_failed' };
          result.unsupported_numbers.push({ text: number.text, sentence: sentence.trim() });
        }
      }
      // 주장은 줄바꿈을 넘어 이어 읽는다 — `체납을\n조회합니다`처럼 문장 중간 줄바꿈으로 갈라지지 않게(codex 3차 HIGH-5).
      for (const sentence of paragraph.replace(/\n/gu, ' ').split(/(?<=[!?。])\s*|(?<=\.)\s+/u).filter(item => item.trim())) {
        const normalized = normalize(sentence);
        for (const claim of claims) {
          if (!normalized.includes(claim.normalized)) continue;
          if (record(sentence)) return { ...result, error: 'fact_check_failed' };
          result.forbidden_hits.push({ text: claim.text, sentence: sentence.trim(), kind: 'forbidden_claims' });
        }
      }
      // 미지원 기능은 브랜드 문단 전체에서 낱말 묶음을 본다 — 문장을 나눠 써도(체납을 확인합니다. 조회 결과를…) 빠지지 않게
      // (codex 7차 HIGH-4). 부정문·화법은 판정하지 않고 사람이 본다(12-05 구조 변경).
      if (!brandParagraph) continue;
      const wholeParagraph = normalize(paragraph);
      for (const feature of unsupportedFeatures) {
        if (!feature.tokens.every(token => wholeParagraph.includes(token))) continue;
        const context = paragraph.trim().slice(0, 500);
        if (record(context)) return { ...result, error: 'fact_check_failed' };
        result.forbidden_hits.push({ text: feature.text, sentence: context, kind: 'not_supported' });
      }
    }
    const legal = findLegalClaims(normalizeNumericText([input.topic, input.text, input.imageText ?? ''].join('\n\n')));
    if (legal.length) result.legal_claims = legal;
    return result;
  } catch {
    return { ...FACT_CHECK_FAILED };
  }
}

function normalize(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{Cf}]/gu, '');
}
