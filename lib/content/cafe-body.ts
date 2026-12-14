// lib/content/cafe-body.ts — 카페 파생 글 본문 = 사람이 승인한 블로그 본문 그대로(링크·블로그 태그만 뺀다).
// 12-11 운영: gpt-4o 가 카페용으로 다시 쓰면서 검토 끝난 법률 문장을 바꿨다('1천만 원을 넘는' → '이상', 계약금 해제 등).
// 법률 문장만 골라 잠그는 방식은 감지기가 놓친 문장(FAQ·목록 줄)을 못 지킨다(12-11 글 실측: 법률 내용 문단 다수 미감지) →
// 본문은 AI 에 맡기지 않고, AI 는 제목·태그만 만든다. 게시된 카페 글 57건 모두 주소·해시태그 0건(12-14 운영 실측)이라
// 그 기준에 맞춰 주소와 블로그 태그 블록만 결정적으로 지운다. 문장은 바꾸지 않는다.

const URL_CHARS = String.raw`https?:\/\/[^\s<>()\[\]（）\`"'가-힣ㄱ-ㅎㅏ-ㅣ]+`; // 한글에서 멈춘다 — 'go.kr에서'의 '에서'는 문장이다
const MD_LINK = new RegExp(String.raw`!?\[([^\]\n]*)\]\(\s*${URL_CHARS}(?:\s+"[^"\n]*")?\s*\)`, 'g'); // [글](주소) → 글
const PAREN_URL = new RegExp(String.raw`\s*[(（]\s*${URL_CHARS}\s*[)）]`, 'g'); // 홈택스(주소)에서 → 홈택스에서
// 주소가 문장 성분인 경우('주소에서'·'`주소` 을 방문해') 지우면 문장이 깨진다 → 주소 대신 도메인 글자만 남긴다
const URL_BEFORE_HANGUL = new RegExp(String.raw`\`?(${URL_CHARS})\`?(?=[ \t]?[가-힣])`, 'g');
const TICK_URL = new RegExp(String.raw`\`\s*${URL_CHARS}\s*\``, 'g');
const BARE_URL = new RegExp(URL_CHARS, 'g');
const ONLY_MARKUP = /^[\s>*\-+_`~:：|]*$/u; // 주소를 빼고 서식 기호만 남은 줄('> 주소'·'- 주소'·'**주소**')
const URL_LABEL = /^[\s>*\-+]*[^\s:：]{0,12}(?:\s[^\s:：]{1,12}){0,2}\s*(?:주소|링크|홈페이지|사이트|페이지)\s*[:：]\s*$/u; // '웹사이트 주소:'만 남은 줄
const BLOG_TAG_LINE = /^\s*(?:\*\*태그:?\*\*:?|태그\s*[:：])/u; // 블로그 프롬프트 §10 의 '**태그:** #…' 줄
const HASHTAG_ONLY = /^\s*(?:#[^\s#]+\s*)+$/u; // '#키워드 #키워드'만 있는 줄(마크다운 제목 '# 제목'은 # 뒤가 공백이라 제외)

function hostOf(url: string): string {
  try { return new URL(url).hostname; } catch { return ''; }
}

function stripUrls(line: string): string | null {
  if (!/https?:\/\//iu.test(line)) return line;
  const out = line.replace(MD_LINK, '$1').replace(PAREN_URL, '')
    .replace(URL_BEFORE_HANGUL, (_m, url: string) => hostOf(url)).replace(TICK_URL, '').replace(BARE_URL, '')
    .replace(/(\S)[ \t]{2,}/gu, '$1 ').replace(/[ \t]+$/u, '').replace(/\s*[:：]$/u, '');
  return ONLY_MARKUP.test(out) || URL_LABEL.test(`${out}:`) ? null : out;
}

/** 블로그 본문을 카페 본문으로. 주소·블로그 태그 블록만 빼고 문장은 그대로 둔다. */
export function blogBodyForCafe(blogText: string): string {
  const lines = blogText.replace(/\r/gu, '').split('\n');
  // 맨 끝 '---' + '**태그:** #…' 블록(블로그 전용 해시태그) — 카페 태그는 별도 [태그]로 만든다
  let end = lines.length;
  while (end > 0 && (lines[end - 1].trim() === '' || BLOG_TAG_LINE.test(lines[end - 1]) || HASHTAG_ONLY.test(lines[end - 1]))) end--;
  if (end < lines.length && end > 0 && /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/u.test(lines[end - 1])) end--;
  const kept = lines.slice(0, end).filter((line) => !BLOG_TAG_LINE.test(line) && !HASHTAG_ONLY.test(line))
    .map(stripUrls).filter((line): line is string => line !== null);
  return kept.join('\n').replace(/\n{3,}/gu, '\n\n').trim();
}
