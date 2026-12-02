// lib/ads/keyword-text.ts — 키워드 문자열 정규화·유효성의 단일 출처.
// 키워드 도구 정제(keywords.ts)와 등록기준 린터(lint.ts)가 같은 규칙을 쓰도록 여기서만 정의한다(두 번째 정규식 금지).
// - 허용 문자: 한글 음절·영문·숫자. 그 밖(특수문자·자모 단독·전각·이모지·제어문자)은 네이버 3906 대상으로 본다.
// - 씨앗(hintKeywords): 공백 없이 한 덩어리. 결과·등록 키워드: 단어 사이 공백 1칸 허용.
const KEYWORD_CHAR = "[가-힣A-Za-z0-9]";
const SEED_RE = new RegExp(`^${KEYWORD_CHAR}+$`);
const PHRASE_RE = new RegExp(`^${KEYWORD_CHAR}+(?: ${KEYWORD_CHAR}+)*$`);

/** 씨앗 최대 길이(설계 가정 — 네이버 공식 한도 미확인). */
export const MAX_KEYWORD_LENGTH = 40;

/** NFC → trim → 연속 공백을 한 칸으로. */
export const collapseKeyword = (text: string): string => text.normalize("NFC").trim().replace(/\s+/g, " ");

/** 중복 판정 키: 공백 제거 + 소문자. */
export const keywordDedupeKey = (text: string): string => text.replace(/ /g, "").toLowerCase();

/** 정규화된 씨앗(공백 없음)이 허용 문자로만 이뤄졌는가. */
export const isValidSeedText = (seed: string): boolean => SEED_RE.test(seed);

/** 정규화된(collapseKeyword) 키워드가 허용 문자 + 단어 사이 공백 1칸으로만 이뤄졌는가. */
export const isValidKeywordPhrase = (keyword: string): boolean => PHRASE_RE.test(keyword);

// 수동 씨앗 관련도(제안 품질 2026-11-11): 결과 키워드가 어떤 수동 씨앗과 ① 정규화 토큰(공백 단위·소문자) 하나가 같거나
// ② 한글 2글자 이상 연속 부분 문자열을 공유하면 관련 있다. ②는 '한글 2글자 쌍(bigram) 하나 공유'와 같다(2글자 이상 공통 ⇔ 공통 쌍 존재).
// 쌍은 토큰 안에서만 만든다(단어 경계를 넘는 쌍은 의미가 없다). 씨앗은 데이터일 뿐이다 — 여기서는 문자열 비교만 한다.
const HANGUL_PAIR_RE = /^[가-힣]{2}$/;
const tokensOf = (text: string): string[] => collapseKeyword(text).toLowerCase().split(" ").filter(isValidSeedText);
function addPairs(token: string, into: Set<string>): Set<string> {
  for (let i = 0; i + 2 <= token.length; i++) if (HANGUL_PAIR_RE.test(token.slice(i, i + 2))) into.add(token.slice(i, i + 2));
  return into;
}

/** 관련도 단계(B3, 2026-11-12): 0 = 관련 없음(제외 — 포함 판정은 위 ①·②와 같다). 남은 것은 일치 강도로
 *  3 = 수동 씨앗 하나를 통째로 포함(공백 무시·소문자 정규화), 2 = 씨앗 토큰 하나를 통째로 공유, 1 = 한글 2글자만 겹침.
 *  씨앗(원문 — 공백으로 토큰을 나누기 위해 정제 전 값을 받는다. 문자열이 아니거나 허용 문자 밖 토큰은 무시). */
export function relevanceTier(seeds: readonly unknown[]): (keyword: string) => 0 | 1 | 2 | 3 {
  const tokens = new Set<string>(), pairs = new Set<string>(), wholes = new Set<string>();
  for (const seed of seeds) {
    if (typeof seed !== "string") continue;
    const seedTokens = tokensOf(seed);
    if (seedTokens.length) wholes.add(seedTokens.join(""));
    for (const token of seedTokens) {
      tokens.add(token);
      addPairs(token, pairs);
    }
  }
  return (keyword) => {
    const kwTokens = tokensOf(keyword);
    const sharesToken = kwTokens.some((token) => tokens.has(token));
    if (!sharesToken && !kwTokens.some((token) => [...addPairs(token, new Set())].some((p) => pairs.has(p)))) return 0;
    const joined = kwTokens.join("");
    if ([...wholes].some((whole) => joined.includes(whole))) return 3;
    return sharesToken ? 2 : 1;
  };
}

/** 씨앗 정제: NFC·trim·공백 제거(네이버가 공백 힌트를 거부하는지는 미검증 — 안전한 쪽), 빈 값·40자 초과·한글/영문/숫자 외 문자 제외,
 *  대소문자 무시 중복 제거. 입력 순서를 유지한다. */
export function sanitizeSeeds(raw: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of raw) {
    if (typeof value !== "string") continue;
    const seed = collapseKeyword(value).replace(/ /g, "");
    if (!seed || seed.length > MAX_KEYWORD_LENGTH || !isValidSeedText(seed)) continue;
    const key = seed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(seed);
  }
  return out;
}
