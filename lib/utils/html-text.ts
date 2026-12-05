/**
 * HTML 조각을 독자가 읽는 글자로 바꾼다 — 태그는 빼고(블록·줄바꿈 태그는 줄바꿈으로 남겨 문단 구조를 지킨다) 엔티티는 해석한다.
 * 강조 태그(<strong>두</strong> 달)나 &nbsp;(월 삼&nbsp;회)가 숫자와 단위를 갈라놓지 못하게 하는 사실 검사 정규화의 첫 단계다
 * (codex 12-05 8차 HIGH-1). 태그 안의 글자(script 내용 포함)는 지우지 않는다. 속성 값은 화면 글이 아니므로 남기지 않는다.
 */
const BLOCK = 'p|div|h[1-6]|ul|ol|table|thead|tbody|tfoot|blockquote|section|article|header|footer|aside|pre|figure|figcaption|hr|form|nav|main';
const LINE = 'li|tr|br|dt|dd|caption';
const CELL = 'td|th';
const NAMED: Record<string, string> = {
  nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", middot: '·', hellip: '…',
  ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', times: '×', divide: '÷', percnt: '%', tilde: '~',
};

function decodeEntity(entity: string, body: string): string {
  if (body[0] === '#') {
    const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
    return Number.isInteger(code) && code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : entity;
  }
  return NAMED[body.toLowerCase()] ?? entity;
}

export function htmlToText(text: string): string {
  if (!/[<&]/.test(text)) return text;
  return text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(new RegExp(`<\\/?(?:${BLOCK})\\b[^>]*>`, 'gi'), '\n\n')
    .replace(new RegExp(`<\\/?(?:${LINE})\\b[^>]*>`, 'gi'), '\n')
    .replace(new RegExp(`<\\/?(?:${CELL})\\b[^>]*>`, 'gi'), ' ')
    .replace(/<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^>]*)?\/?>/g, '')
    .replace(/&(#[0-9]{1,7}|#[xX][0-9A-Fa-f]{1,6}|[A-Za-z]{2,8});/g, (entity, body: string) => decodeEntity(entity, body));
}
