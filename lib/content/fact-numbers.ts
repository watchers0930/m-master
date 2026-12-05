/**
 * 숫자 표현 추출 — "넓게 뽑고 사람이 확인" 구조(12-05 codex 2차 후 구조 변경, 대장 승인).
 * 한국어 의미(조사·단위 경계)를 정규식으로 판정하지 않는다: 숫자는 모두 뽑고, 단위는 근거와 맞춰 보는 데만 쓴다.
 * 단위는 숫자 뒤에 붙은 글자를 통째로 쓰고 조사·서술어 끝만 뗀다(12-05 codex 4차 후 구조 변경). 목록 접두사·첫 글자로 줄이지 않으므로
 * 서로 다른 단위(킬로그램·킬로미터, 달·달러, %·%p)가 합쳐지지 않는다. 떼기에 실패하면 근거와 덜 맞을 뿐(검토 대기 쪽)이다.
 */
import { htmlToText } from '@/lib/utils/html-text';

const SINO_DIGITS = '영공일이삼사오육칠팔구';
// 조(兆)는 '구조·조세·제N조'와 겹쳐 한글 수사에서는 쓰지 않는다(아라비아 숫자 뒤 `3조원`은 그대로 잡힌다).
const SINO_SCALES = '십백천만억';
const ONES = '둘|셋|넷|다섯|여섯|일곱|여덟|아홉|두|세|네';
const TENS = '열|스물|스무|서른|마흔|쉰|예순|일흔|여든|아흔';
// 알려진 단위: 조사 떼기를 여기서 멈추고(시간≠시), 낱말과 겹치는 한글 수사(만약·이만큼)를 숫자로 인정하는 기준.
const UNITS = ['제곱미터', '퍼센트', '개월', '시간', '분의', '가지', '단계', '프로', '%', '㎡', '원', '명', '인', '건', '개',
  '회', '배', '분', '일', '달', '년', '세', '평', '조', '항', '호', '곳', '번', '살', '주', '층', '채', '월', '위', '점', '차', '사람', '마리'];
// 어림수 '수' 뒤에만 인정하는 수 단위(수차례·수군데, codex 8차 HIGH-4). UNITS에 넣으면 한자 수사 모양 낱말(천장·천대)이
// 숫자가 되므로 따로 둔다. 수장·수박과 겹치는 장·박, 대는 뺀다.
const SEVERAL_COUNTERS = new Set(['차례', '바퀴', '군데', '가구', '세대', '권', '통', '그루', '켤레']);
// 단위 뒤에서 떼는 조사·서술어 끝(긴 것 먼저). 단위 낱말의 끝이 될 수 있는 글자(세대의 대·기가의 가·시간의 간·
// 1인당의 당·포대의 대 등)는 넣지 않는다 — 떼면 서로 다른 단위가 합쳐진다(codex 5차 HIGH-1). 못 떼면 오탐 쪽이다.
const ENDINGS = ['이었습니다', '였습니다', '입니다', '이었다', '이라면', '이라는', '이라고', '이에요', '이지만', '으로는', '까지는',
  '부터는', '였다', '이다', '이며', '이고', '이면', '이라', '에서', '에게', '으로', '부터', '까지', '이나', '밖에', '마다',
  '가량', '이상', '이하', '미만', '초과', '이내', '이후', '이전', '정도', '안팎', '내외', '수준', '가까이', '넘게', '남짓',
  '에도', '에는', '로는', '만큼', '처럼', '보다', '은', '는', '이', '을', '를', '의', '에', '와', '과', '로', '도', '만'];
const PARTICLE_START = /[이은는을를의에와과로도만뿐밖까부야요죠입였]/u;
const KEEP_IF_ALONE = new Set(['도']);
const CANONICAL: Record<string, string> = { 퍼센트: '%', 프로: '%', 인: '명', '㎡': '제곱미터' };
// 글 구조를 세는 단위(5가지·3단계)는 사실 주장이 아니다 — 설계 승인 범위의 유일한 단위 예외.
const STRUCTURE_UNITS = new Set(['가지', '단계']);
// 띄어쓰지 않은 고유어 관형형(두·세·네·스무)은 이 단위가 바로 붙을 때만 숫자로 본다(세금·열람·네이버 제외).
const NATIVE_COUNTERS = '명|개|곳|번|가지|살|달|해|채|건|배|마리|시간|주|권|장|사람|층|회|가구|군데|평';
// 한글 수사 모양이지만 낱말인 것(만일·이만큼·오만하다·천천히·만만하다).
const SINO_WORDS = new Set(['만일', '이만', '오만', '천천', '만만', '십분', '공백']);

const SINO_ONLY = new RegExp(`^[${SINO_DIGITS}${SINO_SCALES}조]+$`, 'u');

export interface NumericExpression { text: string; key: string }

const digits: Record<string, number> = { 영: 0, 공: 0, 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9 };
const scales: Record<string, number> = { 십: 10, 백: 100, 천: 1000, 만: 10000, 억: 100000000, 조: 1000000000000 };
const native: Record<string, number> = { 한: 1, 하나: 1, 둘: 2, 두: 2, 셋: 3, 세: 3, 넷: 4, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 스물: 20, 스무: 20, 서른: 30, 마흔: 40, 쉰: 50, 예순: 60, 일흔: 70, 여든: 80, 아흔: 90 };

// 음수 부호는 값의 일부다(`-5%`≠`5%`, codex 3차 HIGH-4). 숫자·글자 뒤의 `-`는 범위·낱말이라 부호가 아니다.
const SIGN = `(?:(?<![\\p{L}\\p{Nd}])[-−–](?=\\p{Nd})|마이너스 ?(?=\\p{Nd}))?`;
const ARABIC = `${SIGN}(?:\\p{Nd}[\\p{Nd},.]*[${SINO_SCALES}조]+ ?)*\\p{Nd}[\\p{Nd},.]*[${SINO_SCALES}조]*`;
// `조`는 금액(일조 원)일 때만 쓴다 — 구조·조세와 겹치므로 아래에서 `원`이 붙을 때만 인정(codex 6차 HIGH-4).
const SINO = `[${SINO_DIGITS}${SINO_SCALES}조]*[${SINO_SCALES}조][${SINO_DIGITS}${SINO_SCALES}조]*`;
const SINO_FRAME = `(?:제 ?[${SINO_DIGITS}${SINO_SCALES}]+ ?조|[${SINO_DIGITS}${SINO_SCALES}]+ ?분의 ?[${SINO_DIGITS}${SINO_SCALES}]+)`;
// 한 글자 한자 수사: 붙여 쓰면 년·개월·%만(이번·세일 같은 낱말 제외), 띄어 쓰면 알려진 단위 앞 모두(월 이 회·삼 명).
// `이`는 지시어(이 일·이 점·이 건·이 곳)와 겹치므로 띄어 써도 아래 단위만(codex 6차 HIGH-2).
const SINO_SINGLE = `[${SINO_DIGITS}](?=(?:년|개월|%|퍼센트)| [\\p{L}%])`;
const DEMONSTRATIVE_UNITS = new Set(['년', '개월', '%', '퍼센트', '회', '명', '배', '원']);
// 고유어 복합수의 일의 자리 `한`(열한 명)은 1이 아니다. 홀로 쓴 `한·하나`(한 번)만 예외.
// 어림수(한두·두세·서너·대여섯)도 수량 주장이다(codex 6차 HIGH-1). 값은 범위 그대로 키로 쓴다.
// 어림수는 닫힌 집합 전체를 둔다(두어·열댓, codex 8차 HIGH-2). 관형형(두어 달)과 홀로 서는 꼴(서넛이)을 나눈다.
const RANGES: Record<string, string> = { 한두: '1~2', 두세: '2~3', 두서너: '2~4', 서너: '3~4', 너덧: '4~5', 너댓: '4~5', 네댓: '4~5',
  너더댓: '4~5', 네다섯: '4~5', 댓: '5~', 대여섯: '5~6', 대엿: '5~6', 예닐곱: '6~7', 일여덟: '7~8', 일고여덟: '7~8', 엳아홉: '8~9',
  여남은: '10~', 열댓: '15~', 열두어: '12~', 스무남은: '20~', 두어: '2~', 한둘: '1~2', 두셋: '2~3', 서넛: '3~4', 두서넛: '2~4' };
const byLength = (words: string[]) => [...words].sort((a, b) => b.length - a.length).join('|');
// 홀로 서는 어림수(서넛이·대여섯은). '두어'·'두세'는 보조동사(해 두어야·두세요)와 겹쳐 관형형으로만 본다.
const RANGES_ALONE = byLength(['한둘', '두셋', '서넛', '두서넛', '너덧', '네댓', '너더댓', '대여섯', '대엿', '예닐곱', '여남은', '열댓', '스무남은']);
const NATIVE = `(?:${byLength(Object.keys(RANGES))}|(?:${TENS})(?:하나|한|${ONES})?|(?:${ONES}))(?=[ ](?=\\p{L})|(?:${NATIVE_COUNTERS}))`;
// 홀로 서는 고유어 수(셋입니다·둘뿐, codex 4차 HIGH-1) — 뒤가 조사뿐이거나 단위일 때만(그룹 4, 둘러보다·셋업 제외).
const FULL_ONES = '하나|둘|셋|넷|다섯|여섯|일곱|여덟|아홉';
const NATIVE_FULL = `(?:${RANGES_ALONE}|(?:열|스물|서른|마흔|쉰|예순|일흔|여든|아흔)(?:${FULL_ONES})?|(?:둘|셋|넷|다섯|여섯|일곱|여덟|아홉))`;
// 한글 수사는 낱말 첫머리에서 시작한다(삼성·주일만). 낱말에 붙은 금액형(총삼십명)은 단위가 붙을 때만(그룹 3).
// 아라비아 숫자는 어디서든 숫자다(총37명).
// 수량을 뜻하는 낱말(닫힌 집합) — 날수·주·분수 낱말. 반례마다 하나씩 더하지 않고 집합 전체를 둔다(codex 7차 HIGH-2·3).
const QUANTITY_WORDS: Record<string, string> = {
  하루: '1:일', 이틀: '2:일', 사흘: '3:일', 나흘: '4:일', 닷새: '5:일', 엿새: '6:일', 이레: '7:일', 여드레: '8:일', 아흐레: '9:일',
  열흘: '10:일', 보름: '15:일', 일주일: '1:주', 이주일: '2:주', 절반: '1/2:', 반값: '1/2:값', 반액: '1/2:값', 반년: '1/2:년',
  반나절: '1/2:나절', 반달: '1/2:달',
};
// 홀로 쓴 '반'(반으로 줄어듭니다·한 달 반)도 분수다(codex 8차 HIGH-3). 낱말 속 반(반환·반대·반드시·반려)은 뒤 글자로 거른다.
const HALF = '반(?=$|[\\s.,!?·)\\]]|으로|이|은|을|도|만|의|에|쯤)';
const WORDS = `${byLength(Object.keys(QUANTITY_WORDS))}|${HALF}`;
// 어림수 `수`(수개월·수년·수십 명) — 뒤에 배수 글자나 알려진 단위가 올 때만(수수료·수정·수입 제외, codex 7차 HIGH-1).
const SEVERAL = `수[십백천만억]*`;
const PATTERN = new RegExp(`(${ARABIC})|(?<!\\p{L})(${SINO_FRAME}|${SINO}|${SINO_SINGLE}|${NATIVE})|(${SINO})|(?<!\\p{L})(${NATIVE_FULL})|(?<!\\p{L})(${WORDS})|(?<!\\p{L})(${SEVERAL})`, 'gu');

/** HTML 태그·엔티티와 강조·제로폭 문자가 숫자와 단위를 갈라놓지 못하게, 공백은 한 칸으로(긴 공백 우회 codex 2차 MED-7). */
export function normalizeNumericText(text: string): string {
  return htmlToText(text).normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/~~|[*_`]/g, '').replace(/[^\S\n]+/gu, ' ');
}

function numericValue(raw: string): number {
  raw = raw.replace(/[\s,]/g, '');
  if (raw in native) return native[raw];
  for (const [prefix, value] of Object.entries(native)) {
    if (value >= 10 && raw.startsWith(prefix) && raw.slice(prefix.length) in native) return value + native[raw.slice(prefix.length)];
  }
  let total = 0, section = 0, current: number | null = null, sectionStarted = false;
  for (const part of raw.match(/\d+(?:\.\d+)?|./g) ?? []) {
    const scale = scales[part];
    if (scale >= 10000) {
      total += (sectionStarted ? section + (current ?? 0) : (current ?? 1)) * scale;
      section = 0; current = null; sectionStarted = false;
    } else if (scale) { section += (current ?? 1) * scale; current = null; sectionStarted = true; }
    else if (part in digits) current = digits[part];
    else if (/^\d/.test(part)) current = Number(part);
    else return NaN;
  }
  return total + section + (current ?? 0);
}

/** 숫자 뒤 단위(붙은 글자 통째에서 조사·서술어 끝만 뗀 것)와 화면 표시용 길이. 단위가 없으면 ''. */
function unitAt(source: string, index: number): { unit: string; length: number } {
  const rest = source.slice(index, index + 24);
  const gap = rest.match(/^여? ?/u)?.[0].length ?? 0;
  const run = rest.slice(gap).match(/^[\p{L}%㎡]{1,16}/u)?.[0] ?? '';
  // `3분의 2`의 분의는 분(시간)이 아니다.
  if (run.startsWith('분의')) return { unit: '분의', length: gap + 2 };
  let unit = run;
  while (!UNITS.includes(unit)) {
    const ending = ENDINGS.find(item => unit.endsWith(item) && (unit.length > item.length || !KEEP_IF_ALONE.has(item)));
    if (!ending) break;
    unit = unit.slice(0, -ending.length);
  }
  return { unit, length: unit ? gap + unit.length : 0 };
}

function keyFor(raw: string): string {
  const compact = raw.replace(/[\s,]/g, '').replace(/\.$/u, '');
  if (compact in RANGES) return RANGES[compact];
  // ASCII가 아닌 숫자(٣)는 값으로 바꾸지 않고 그대로 근거와 맞춘다 — 빠지지 않고 검토 대기로 간다.
  if (/[^0-9.가-힣]/u.test(compact)) return compact;
  const value = numericValue(compact);
  return Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER ? String(value) : compact;
}

function isListIndex(source: string, index: number, end: number): boolean {
  const lineStart = source.lastIndexOf('\n', index - 1) + 1;
  return /^ ?(?:#{1,6} ?)?(?:[-+] ?)?$/u.test(source.slice(lineStart, index)) && /^[.)](?: |$)/u.test(source.slice(end, end + 2));
}

export function extractNumbers(text: string): NumericExpression[] {
  const source = normalizeNumericText(text);
  const expressions: NumericExpression[] = [];
  for (const match of source.matchAll(PATTERN)) {
    const index = match.index ?? 0;
    const raw = match[0].replace(/[.,]+$/u, '');
    const end = index + raw.length;
    const sign = raw.match(/^(?:[-−–]|마이너스 ?)/u)?.[0] ?? '';
    const body = raw.slice(sign.length);
    if (match[5] !== undefined) { expressions.push({ text: raw, key: QUANTITY_WORDS[raw] ?? '1/2:' }); continue; }
    // 보조동사 '두다'(확인해 두어 보세요)는 어림수 '두어'가 아니다.
    if (raw === '두어' && /[아어여해워와져쳐켜혀] $/u.test(source.slice(0, index))) continue;
    const hangul = match[2] ?? match[3] ?? match[4];
    if (match[1] !== undefined && !sign && isListIndex(source, index, end)) continue;
    const frame = match[2]?.match(/^제 ?(.+?) ?조$|^(.+?) ?분의 ?(.+)$/u);
    if (frame?.[1]) { expressions.push({ text: raw, key: `${keyFor(frame[1])}:조항` }); continue; }
    if (frame?.[2]) {
      expressions.push({ text: raw, key: `${keyFor(frame[2])}:분의` }, { text: raw, key: `${keyFor(frame[3])}:` });
      continue;
    }
    // 아라비아 `제109조`는 조항, `3조원`은 금액이다.
    if (!sign && /조$/u.test(raw) && /제 ?$/u.test(source.slice(0, index))) {
      expressions.push({ text: raw, key: `${keyFor(raw.slice(0, -1))}:조항` });
      continue;
    }
    const found = unitAt(source, end);
    let unit = found.unit;
    if (STRUCTURE_UNITS.has(unit)) continue;
    // 낱말과 겹치는 모양(만약·억울·만일·이만큼·총무)은 목록 단위가 붙을 때만 숫자다(만 원·이만 원·총삼십명, codex 3차 HIGH-1).
    const known = UNITS.includes(unit) || /^[A-Za-z%㎡]/u.test(unit);
    if (match[6] !== undefined && raw.length === 1 && !known && !SEVERAL_COUNTERS.has(unit)) continue;
    const sinoShape = hangul !== undefined && SINO_ONLY.test(raw);
    if (sinoShape && !known && (raw.length === 1 || SINO_WORDS.has(raw) || match[3] !== undefined)) continue;
    if (sinoShape && raw.length === 1 && raw === '이' && !DEMONSTRATIVE_UNITS.has(unit)) continue;
    if (sinoShape && raw.includes('조') && unit !== '원') continue;
    // 홀로 선 고유어 수는 낱말에 바로 이어질 때(둘러보다·셋업·열심히)만 버린다. 조사로 시작하거나 띄어 쓴 뒤 낱말이면 숫자다
    // — 떼지 못한 서술어(다섯이었어요·둘이죠)가 숫자를 지우지 않게(codex 5차 HIGH-2).
    if (match[4] !== undefined && unit && !known && source[end] !== ' ' && !PARTICLE_START.test(source[end])) continue;
    const value = `${sign ? '-' : ''}${keyFor(body)}`;
    // 달력(연도·월·일)은 수량 주장이 아니다. 기간(2년·3개월·30일 이내)은 계속 검사한다.
    if (unit === '년' && /^\d{4}$/u.test(raw) && Number(raw) >= 1900 && Number(raw) <= 2199) continue;
    if (unit === '월' && Number(value) >= 1 && Number(value) <= 12) continue;
    if (unit === '일' && /\d{1,2} ?월 ?$/u.test(source.slice(0, index))) continue;
    if (unit === '조' && /제 ?$/u.test(source.slice(0, index))) unit = '조항';
    // 화면 표시는 붙은 단위나 알려진 단위까지만(`1 확정일자`처럼 띄어 쓴 다음 낱말은 키에만 쓴다).
    const shown = known || source[end] !== ' ' ? found.length : 0;
    expressions.push({ text: source.slice(index, end + shown), key: `${value}:${CANONICAL[unit] ?? unit}` });
  }
  return expressions;
}
