// lib/seo/direct/html.ts — SEO 직접 확인용 HTML 근거 추출(순수 함수, I/O 없음).
// meta robots·헤딩(h1~h6) 순서·내부 <a href>·application/ld+json 블록·microdata(itemscope) 존재를 뽑는다.
// 트리 생성(parse)은 깊게 중첩된 요소에서 제곱 시간이 나므로 쓰지 않고(lib/ads/tracking/script-strings.ts 와 같은 이유),
// 표준 토크나이저 parse5(8.0.1 고정)의 토큰만 받아 선형 시간으로 읽는다. 속성 폭탄은 같은 선형 사전 검사로 거절한다.
// JSON-LD 는 JSON.parse 만 한다(실행하지 않음). 스키마 의미·검색엔진 적합성은 검증하지 않는다.
import { Tokenizer, TokenizerMode } from "parse5";
import { tooManyAttributes } from "@/lib/ads/tracking/script-strings";

export const LINKS_PER_PAGE = 20;
export const MAX_LINK_LENGTH = 512;
const MAX_HEADINGS = 200;
const MAX_META = 10;
const MAX_META_LENGTH = 300;
const MAX_JSONLD_BLOCKS = 64;
const MAX_JSONLD_BYTES = 256 * 1024;
/** 이 이름의 meta 만 판정에 쓴다(진단 UA 와 전체). googlebot 같은 다른 이름은 세기만 한다. */
const OUR_META = new Set(["robots", "minteq-seo-check"]);

export interface HtmlEvidence {
  metaRobots: string[];
  otherBotMeta: number;
  headings: number[];
  jsonLd: { blocks: number; errors: number };
  microdata: boolean;
  /** 같은 호스트 내부 링크(문서 순서, fragment 제거, 중복·자기 자신 제외, 최대 LINKS_PER_PAGE). */
  links: string[];
  /** 상한을 넘어 확인 대상에서 빠진 내부 링크 수. */
  skippedLinks: number;
}

const RAW_MODE: Record<string, number> = {
  script: TokenizerMode.SCRIPT_DATA, style: TokenizerMode.RAWTEXT, xmp: TokenizerMode.RAWTEXT, iframe: TokenizerMode.RAWTEXT,
  noembed: TokenizerMode.RAWTEXT, noframes: TokenizerMode.RAWTEXT, noscript: TokenizerMode.RAWTEXT,
  textarea: TokenizerMode.RCDATA, title: TokenizerMode.RCDATA, plaintext: TokenizerMode.PLAINTEXT,
};
type Attr = { name: string; value: string };
type TagTok = { tagName: string; attrs: Attr[]; selfClosing: boolean };
type CharTok = { chars: string };

// 양끝을 직접 훑는다 — 끝 공백 정규식은 긴 중간 공백에서 제곱 시간이었다(script-strings.ts 와 같은 이유).
const isSpace = (c: number) => c === 9 || c === 10 || c === 12 || c === 13 || c === 32;
function strip(v: string) {
  let a = 0, b = v.length;
  while (a < b && isSpace(v.charCodeAt(a))) a++;
  while (b > a && isSpace(v.charCodeAt(b - 1))) b--;
  return v.slice(a, b);
}

/** 내부 링크 정규화 — http(s)·페이지와 같은 호스트·fragment 제거. 자기 자신·mailto·tel·javascript 는 null. base 는 상대 주소 해석 기준. */
export function internalLink(href: string, base: URL, pageUrl: string): string | null {
  const raw = strip(href);
  if (!raw || raw.startsWith("#")) return null;
  let u: URL;
  try { u = new URL(raw, base); } catch { return null; }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || u.username || u.password) return null;
  let page: URL;
  try { page = new URL(pageUrl); } catch { return null; }
  // 내부 = 페이지와 같은 호스트(<base href> 가 다른 호스트를 가리켜도 그 호스트는 내부가 아니다 — 다른 사이트를 요청하지 않게).
  if (u.hostname.toLowerCase() !== page.hostname.toLowerCase()) return null;
  u.hash = "";
  page.hash = "";
  const s = u.toString();
  return s === page.toString() || s.length > MAX_LINK_LENGTH ? null : s;
}

/** HTML 근거. 속성 폭탄 같은 비정상 입력이면 null(판정 불가). pageUrl 은 최종 응답 주소. */
export function extractHtml(html: string, pageUrl: string): HtmlEvidence | null {
  if (tooManyAttributes(html)) return null;
  let base: URL;
  try { base = new URL(pageUrl); } catch { return null; }
  const out: HtmlEvidence = { metaRobots: [], otherBotMeta: 0, headings: [], jsonLd: { blocks: 0, errors: 0 }, microdata: false, links: [], skippedLinks: 0 };
  const seen = new Set<string>();
  let templateDepth = 0, foreignDepth = 0, selectDepth = 0, baseSet = false;
  let ld: string | null = null; // 지금 읽는 ld+json 본문
  const finishLd = () => {
    if (ld === null) return;
    if (out.jsonLd.blocks < MAX_JSONLD_BLOCKS) {
      out.jsonLd.blocks++;
      const text = strip(ld);
      if (!text || text.length > MAX_JSONLD_BYTES) out.jsonLd.errors++;
      else try { JSON.parse(text); } catch { out.jsonLd.errors++; }
    }
    ld = null;
  };
  const attr = (t: TagTok, name: string) => t.attrs.find((a) => a.name === name)?.value; // 중복 속성은 토크나이저가 첫 번째만 남긴다(표준)
  const tokenizer: Tokenizer = new Tokenizer({ sourceCodeLocationInfo: false }, {
    onStartTag: (t: TagTok) => {
      const name = t.tagName;
      if ((name === "svg" || name === "math") && !t.selfClosing) { foreignDepth++; return; }
      if (foreignDepth > 0) return;
      if (name === "select") selectDepth++;
      if (name === "template") { templateDepth++; return; }
      const mode = RAW_MODE[name];
      if (mode !== undefined && !(name === "noscript" && selectDepth > 0)) tokenizer.state = mode;
      if (templateDepth > 0) return;
      if (t.attrs.some((a) => a.name === "itemscope")) out.microdata = true;
      if (/^h[1-6]$/.test(name) && out.headings.length < MAX_HEADINGS) out.headings.push(Number(name[1]));
      else if (name === "meta") {
        const metaName = strip(attr(t, "name") ?? "").toLowerCase();
        if (OUR_META.has(metaName)) { if (out.metaRobots.length < MAX_META) out.metaRobots.push((attr(t, "content") ?? "").slice(0, MAX_META_LENGTH)); }
        else if (metaName && metaName !== "viewport" && /bot|crawler|spider/.test(metaName)) out.otherBotMeta++;
      } else if (name === "base" && !baseSet) {
        const href = attr(t, "href");
        if (href !== undefined) { baseSet = true; try { const b = new URL(strip(href), base); if (b.protocol === "http:" || b.protocol === "https:") base = b; } catch { /* 잘못된 base 는 무시(브라우저와 같이 문서 주소 유지) */ } }
      } else if (name === "a") {
        const href = attr(t, "href");
        const link = href === undefined ? null : internalLink(href, base, pageUrl);
        if (link && !seen.has(link)) {
          seen.add(link);
          if (out.links.length < LINKS_PER_PAGE) out.links.push(link);
          else out.skippedLinks++;
        }
      } else if (name === "script" && strip(attr(t, "type") ?? "").toLowerCase() === "application/ld+json") ld = "";
    },
    onEndTag: (t: TagTok) => {
      if ((t.tagName === "svg" || t.tagName === "math") && foreignDepth > 0) { foreignDepth--; return; }
      if (foreignDepth > 0) return;
      if (t.tagName === "select" && selectDepth > 0) selectDepth--;
      if (t.tagName === "template" && templateDepth > 0) templateDepth--;
      if (t.tagName === "script") finishLd();
    },
    onCharacter: (t: CharTok) => { if (ld !== null && ld.length <= MAX_JSONLD_BYTES) ld += t.chars; },
    onWhitespaceCharacter: (t: CharTok) => { if (ld !== null && ld.length <= MAX_JSONLD_BYTES) ld += t.chars; },
    onNullCharacter: (t: CharTok) => { if (ld !== null) ld += t.chars; },
    onComment: () => {}, onDoctype: () => {}, onEof: () => finishLd(), onParseError: () => {},
  } as unknown as ConstructorParameters<typeof Tokenizer>[1]);
  tokenizer.write(html, true);
  return out;
}

/** meta robots·X-Robots-Tag 지시어에 noindex(또는 none)가 있는가. */
export const hasNoindex = (directives: string[]) =>
  directives.some((d) => d.toLowerCase().split(/[\s,]+/).some((v) => v === "noindex" || v === "none"));

/** 값에 콜론이 붙어도 UA 접두가 아닌 지시어(구글 문서의 값 있는 지시어). */
const VALUE_DIRECTIVES = new Set(["unavailable_after", "max-snippet", "max-image-preview", "max-video-preview"]);

/**
 * X-Robots-Tag(여러 헤더는 fetch 가 ", " 로 합친다)를 UA 범위별로 나눈다.
 * 'googlebot: noindex, nofollow' 처럼 UA 접두가 나오면 다음 접두 전까지의 지시어가 그 UA 범위다.
 * 판정에는 접두가 없거나 minteq-seo-check·* 인 지시어만 쓴다(§4.2). 다른 UA 지시어는 세기만 한다.
 */
export function xRobotsScopes(header: string | null): { ours: string[]; others: number } {
  const ours: string[] = [];
  let others = 0;
  let scope: string | null = null;
  for (const part of (header ?? "").split(",")) {
    let token = strip(part);
    if (!token) continue;
    const colon = token.indexOf(":");
    const name = colon > 0 ? strip(token.slice(0, colon)).toLowerCase() : "";
    if (name && /^[a-z0-9_*-]+$/.test(name) && !VALUE_DIRECTIVES.has(name)) { scope = name; token = strip(token.slice(colon + 1)); if (!token) continue; }
    if (scope === null || scope === "*" || scope === "minteq-seo-check") ours.push(token);
    else others++;
  }
  return { ours, others };
}
