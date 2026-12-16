// lib/publish/naver-blog-html.ts — 마크다운 콘텐츠 → 네이버 블로그 붙여넣기용 HTML (순수 함수)
// 대장이 브라우저에서 이 HTML을 복사해 스마트에디터에 붙여 넣는다(12-10 대장 시험: 소제목 유지, 주소로 건 사진은 함께 들어옴,
// 파일에 넣은 data: 사진은 빠짐). 그래서 사진은 http(s) 주소로만 건다. 자동 게시(Playwright)는 네이버 약관상 쓰지 않는다.
// 처리 문법은 운영 블로그 글 87개 실측(12-10): ##·###·####, **굵게**·*기울임*, -·숫자 목록(들여쓰기 포함), 표, 인용, ---,
// [글](주소)·목차 #앵커 링크, `코드` 기호, [이미지: 설명], 맨 주소. # 제목은 글 제목 칸에 따로 넣으므로 본문에서 뺀다.

function esc(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SAFE_URL = /^https?:\/\/[^\s"'<>]+$/i;
const LINK = /\[([^\]]+)\]\(([^)\s]+)\)/g;
// 맨 주소는 ASCII 주소 문자만 — 한국어 본문에서 주소 뒤에 붙은 조사('…/page에서')·자리 표시 문자가 링크에 끼지 않게(반증 검토 MED)
const BARE_URL = /https?:\/\/[A-Za-z0-9\-._~:/?#@!$&*+,;=%]+/g;
const MARK = '';
const MARK_RE = /(\d+)/g;

/** 링크 주소 변환(기본 = 그대로). 게시용 HTML은 자사 링크에 UTM을 붙인다(blog-html.ts) — 보이는 글자는 원래 주소 그대로. */
export type HrefTransform = (href: string) => string;
const SAME: HrefTransform = (href) => href;

/** 인라인 서식. 원문을 먼저 이스케이프한 뒤 표식만 태그로 바꾼다(원문 HTML은 글자로 남음). 링크는 http(s)만 살리고 #앵커·기타는 글만 남긴다. */
export function inlineFormat(raw: string, href: HrefTransform = SAME): string {
  const links: string[] = [];
  const keep = (html: string) => `${MARK}${links.push(html) - 1}${MARK}`;
  let text = raw
    .split(MARK).join('') // 자리 표시 문자는 원문에서 먼저 지운다(원문에 있으면 링크 자리로 오인)
    .replace(/`([^`]+)`/g, '$1') // 코드 기호는 블로그 본문에 의미가 없어 벗긴다(운영 글 77곳: `**2026년**` 같은 오용)
    .replace(/\s*\[이미지:[^\]]*\]\s*/g, ' ').trim(); // 문단 중간에 낀 이미지 표시(운영 1건)는 사진 자리가 아니므로 지운다
  text = text.replace(LINK, (_m, label: string, target: string) =>
    SAFE_URL.test(target) ? keep(`<a href="${esc(href(target))}">${emphasis(esc(label))}</a>`) : keep(emphasis(esc(label))));
  text = text.replace(BARE_URL, (found) => {
    const url = found.replace(/[.,;:!?)]+$/, ''); // 문장 끝 마침표·쉼표는 링크 밖으로
    return keep(`<a href="${esc(href(url))}">${esc(url)}</a>`) + found.slice(url.length);
  });
  return emphasis(esc(text)).replace(MARK_RE, (_m, i: string) => links[Number(i)]);
}

function emphasis(escaped: string): string {
  return escaped
    .replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g, '$1<em>$2</em>');
}

// 반복 단위가 겹치지 않게(#[^\s#]+) — '#a#b#c 등'처럼 붙여 쓴 줄에서 지수적으로 느려지던 정규식(반증 검토 HIGH, 실측 22개 10초)
const TAG_LINE = /^\**\s*태그\s*:?\s*\**\s*:?\s*(?:#[^\s#]+\s*)+$/;
const isTagLine = (line: string) => line.length <= 500 && TAG_LINE.test(line);

/** 본문 끝 '태그: #a #b' 줄의 태그(운영 글 87개 중 86개에 있음) — 발행 설정 태그 칸 후보로 쓴다. */
export function extractBodyTags(text: string): string[] {
  return text.split('\n').map(l => l.trim()).filter(isTagLine).flatMap(l => l.match(/#[^\s#]+/g) ?? []).map(t => t.slice(1));
}

type ListKind = 'ul' | 'ol';

export function markdownToBlogHtml(text: string, bodyImageUrls: string[] = [], href: HrefTransform = SAME): string {
  const out: string[] = [];
  // 하위 목록은 상위 <li> 안에 넣는다(<li>a<ul>…</ul></li>) — 그래서 li 를 바로 닫지 않고 다음 항목·목록 종료 때 닫는다
  const listStack: { kind: ListKind; indent: number; liOpen: boolean }[] = [];
  let table: string[][] = [];
  let quote: string[] = [];
  let imgIdx = 0;

  const popList = () => {
    const l = listStack.pop()!;
    if (l.liOpen) out.push('</li>');
    out.push(`</${l.kind}>`);
  };
  const closeLists = (toIndent = -1) => { while (listStack.length && listStack[listStack.length - 1].indent > toIndent) popList(); };
  const flushTable = () => {
    if (!table.length) return;
    const [head, ...rows] = table;
    out.push('<table>', `<thead><tr>${head.map(c => `<th>${inlineFormat(c, href)}</th>`).join('')}</tr></thead>`);
    if (rows.length) out.push('<tbody>', ...rows.map(r => `<tr>${r.map(c => `<td>${inlineFormat(c, href)}</td>`).join('')}</tr>`), '</tbody>');
    out.push('</table>');
    table = [];
  };
  const flushQuote = () => {
    if (!quote.length) return;
    out.push(`<blockquote>${quote.map((q) => inlineFormat(q, href)).join('<br>')}</blockquote>`);
    quote = [];
  };
  const block = (html: string) => { closeLists(); out.push(html); };

  for (const rawLine of text.split('\n')) {
    const line = rawLine.replace(/\s+$/, '');
    const trimmed = line.trim();

    // 본문 끝 '태그: #a #b' 줄 — 태그는 발행 설정 태그 칸에 넣으므로 본문에 해시태그 줄을 남기지 않는다(12-07 게시 글에서 노출)
    if (isTagLine(trimmed)) continue;
    if (/^```/.test(trimmed)) continue; // 표를 코드 블록으로 감싼 글(운영 3건) — 울타리 줄만 버리고 안의 표는 그대로 변환

    if (/^\|.*\|$/.test(trimmed)) {
      if (/^\|[\s:|-]+\|$/.test(trimmed)) continue; // 구분 행
      flushQuote(); closeLists();
      table.push(trimmed.slice(1, -1).split('|').map(c => c.trim()));
      continue;
    }
    flushTable();

    const quoteMatch = trimmed.match(/^>\s?(.*)$/);
    if (quoteMatch) { closeLists(); if (quoteMatch[1]) quote.push(quoteMatch[1]); continue; }
    flushQuote();

    if (!trimmed) { closeLists(); continue; }

    const img = trimmed.match(/^\[이미지:\s*(.+?)\]$/);
    if (img) {
      closeLists();
      const url = bodyImageUrls[imgIdx++];
      if (url && SAFE_URL.test(url)) out.push(`<p><img src="${esc(url)}" alt="${esc(img[1])}" style="max-width:100%;height:auto"></p>`);
      continue;
    }

    const heading = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      if (level === 1) { closeLists(); continue; } // 글 제목은 제목 칸에 따로
      const tag = level === 2 ? 'h2' : 'h3';
      block(`<${tag}>${inlineFormat(heading[2].replace(/\*\*/g, ''), href)}</${tag}>`);
      continue;
    }

    if (/^([-*_])\1{2,}$/.test(trimmed)) { block('<hr>'); continue; }

    // 숫자 목록은 1~3자리만 — '2026. 12. 10 기준…' 같은 날짜 문장이 목록이 되며 연도가 사라지던 결함(반증 검토 MED)
    const item = /^\s*\d{4}\.\s*\d{1,2}\./.test(line) ? null : line.match(/^(\s*)(?:([-*+])|(\d{1,3})[.)])\s+(.+)$/);
    if (item) {
      const indent = item[1].replace(/\t/g, '    ').length;
      const kind: ListKind = item[2] ? 'ul' : 'ol';
      const no = item[3] ? Number(item[3]) : 0;
      closeLists(indent);
      let top = listStack[listStack.length - 1];
      if (top && top.indent === indent && top.kind !== kind) { popList(); top = listStack[listStack.length - 1]; }
      if (top && top.indent === indent) {
        if (top.liOpen) out.push('</li>');
      } else {
        // 새 번호 목록이 1이 아니면 원래 번호에서 시작(문단으로 끊겨도 2·3으로 보이게)
        const start = kind === 'ol' && no > 1 ? ` start="${no}"` : '';
        listStack.push({ kind, indent, liOpen: false });
        out.push(`<${kind}${start}>`);
      }
      listStack[listStack.length - 1].liOpen = true;
      out.push(`<li>${inlineFormat(item[4], href)}`);
      continue;
    }

    closeLists();
    out.push(`<p>${inlineFormat(trimmed, href)}</p>`);
  }
  flushTable(); flushQuote(); closeLists();
  return out.join('\n');
}
