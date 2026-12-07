// lib/ads/tracking/script-strings.ts — <script> 본문에서 '실제 값으로 쓰이는 문자열'만 뽑는다(주석은 자동 제외).
// 직접 짠 주석 제거기는 정규식/나눗셈·키워드·템플릿·줄 연속에서 같은 계열 결함이 반복됐다(codex 재검토 MED 반복 → 설계 재정비).
// → 검증된 JS 파서 acorn(8.16.0 고정)으로 전체를 해석하며 만든 토큰에서 문자열·템플릿 조각만 모은다. 해석에 실패하면 빈 목록(보수적 — 설치로 보지 않음).
import { parse } from "acorn";
import { Tokenizer, TokenizerMode } from "parse5";

/** JS 로 실행되는 스크립트 종류(type 이 없거나 이것들). JSON 데이터 스크립트는 따로 읽는다. ld+json·text/plain·템플릿은 제외. */
const JS_TYPES = new Set(["", "text/javascript", "application/javascript", "module", "text/ecmascript", "application/ecmascript"]);
const JSON_TYPES = new Set(["application/json"]);

type Tok = { type: { label: string }; value?: unknown };
/** 전체 파서가 만든 토큰만 쓴다 — 토크나이저 단독은 정규식/나눗셈 문맥을 짐작해 o.if() / 2, for await (…) /re/ 에서 틀렸다. */
/** 태그의 실제 실행 모드(classic=script, type=module=module) 하나로만 해석한다 — 다시 시도하면 브라우저가 실행하지 못할 코드도 인정했다(codex MED). */
function jsStrings(code: string, sourceType: "script" | "module", out: string[]): void {
  const found: string[] = [];
  try {
    parse(code, {
      ecmaVersion: "latest", sourceType, allowHashBang: true,
      onToken: (t) => { const tok = t as unknown as Tok; if ((tok.type.label === "string" || tok.type.label === "template") && typeof tok.value === "string") found.push(tok.value); },
    });
  } catch {
    return; // 문법 오류 — 이 스크립트의 문자열은 근거로 쓰지 않는다
  }
  for (const v of found) out.push(v); // 펼쳐 넣기(...)는 인자 개수 한도로 큰 스크립트에서 RangeError(codex MED)
}

/** JSON 의 모든 문자열 값(반복문 — 깊이 1만 같은 입력에서 재귀가 터져 일부만 반영되던 문제, codex LOW). 형식 오류면 근거 없음. */
function jsonStrings(text: string, out: string[]): void {
  let root: unknown;
  try { root = JSON.parse(text); } catch { return; }
  const stack: unknown[] = [root];
  while (stack.length) {
    const v = stack.pop();
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) for (const x of v) stack.push(x);
    else if (v && typeof v === "object") for (const x of Object.values(v)) stack.push(x);
  }
}

/** tags 는 실행되는 스크립트의 주소(src·preload href), strings 는 본문 문자열 값, dataStrings 는 Next.js 데이터(__NEXT_DATA__) 문자열 — 키 후보로만. */
export type ScriptEvidence = { tags: string[]; strings: string[]; dataStrings: string[] };

const stripAscii = (v: string) => v.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, "");

// 원문(raw text)으로 읽어야 하는 요소 — 트리 생성기가 하던 토크나이저 상태 전환을 표준대로 대신한다.
const RAW_MODE: Record<string, number> = {
  script: TokenizerMode.SCRIPT_DATA, style: TokenizerMode.RAWTEXT, xmp: TokenizerMode.RAWTEXT, iframe: TokenizerMode.RAWTEXT,
  noembed: TokenizerMode.RAWTEXT, noframes: TokenizerMode.RAWTEXT, noscript: TokenizerMode.RAWTEXT,
  textarea: TokenizerMode.RCDATA, title: TokenizerMode.RCDATA, plaintext: TokenizerMode.PLAINTEXT,
};
type Attr = { name: string; value: string };
type TagTok = { tagName: string; attrs: Attr[]; selfClosing: boolean };
type CharTok = { chars: string };

/**
 * 페이지의 실행되는 스크립트 근거. HTML 은 브라우저와 같은 표준 토크나이저 parse5(8.0.1 고정)로 읽는다 — 정규식으로 읽으면 다른 속성 따옴표 안의
 * type·id 위조, 따옴표 안 '>', 문자 참조, 닫는 태그 없는 입력의 제곱 시간이 났다(codex MED). 트리 생성(parse)은 깊이 중첩된 요소에서
 * 제곱 시간이 나므로(codex HIGH: <div>×40만) 쓰지 않는다 — 토큰만 받아 선형 시간. 주석·<template> 안은 제외.
 */
export function scriptEvidence(html: string): ScriptEvidence {
  const tags: string[] = [], strings: string[] = [], dataStrings: string[] = [];
  let templateDepth = 0;
  let open: { attrs: Attr[]; text: string } | null = null; // 지금 읽는 <script>
  const finish = () => {
    if (!open) return;
    const attr = (name: string) => open!.attrs.find((a) => a.name === name)?.value; // 중복 속성은 토크나이저가 첫 번째만 남긴다(표준)
    const rawType = attr("type");
    const type = rawType === undefined ? "" : stripAscii(rawType).toLowerCase();
    if (JSON_TYPES.has(type)) { if (attr("id") === "__NEXT_DATA__") jsonStrings(open.text, dataStrings); }
    else if (JS_TYPES.has(type)) {
      tags.push(attr("src") ?? "");
      jsStrings(open.text, type === "module" ? "module" : "script", strings);
    }
    open = null;
  };
  const tokenizer: Tokenizer = new Tokenizer({ sourceCodeLocationInfo: false }, {
    onStartTag: (t: TagTok) => {
      const name = t.tagName;
      if (name === "template") { templateDepth++; return; }
      if (name === "link" && templateDepth === 0) {
        const as = t.attrs.find((a) => a.name === "as")?.value ?? "";
        // Next.js(next/script)는 wcslog.js 를 <link rel="preload" as="script"> 로 싣고 런타임에 실행한다(12-06 실측).
        if (stripAscii(as).toLowerCase() === "script") tags.push(t.attrs.find((a) => a.name === "href")?.value ?? "");
      }
      const mode = RAW_MODE[name];
      if (mode !== undefined && !t.selfClosing) tokenizer.state = mode;
      if (name === "script" && templateDepth === 0) open = { attrs: t.attrs, text: "" };
    },
    onEndTag: (t: TagTok) => {
      if (t.tagName === "template" && templateDepth > 0) templateDepth--;
      if (t.tagName === "script") finish();
    },
    onCharacter: (t: CharTok) => { if (open) open.text += t.chars; },
    onWhitespaceCharacter: (t: CharTok) => { if (open) open.text += t.chars; },
    onNullCharacter: (t: CharTok) => { if (open) open.text += t.chars; },
    onComment: () => {}, onDoctype: () => {}, onEof: () => finish(), onParseError: () => {},
  } as unknown as ConstructorParameters<typeof Tokenizer>[1]);
  tokenizer.write(html, true);
  return { tags, strings, dataStrings };
}
