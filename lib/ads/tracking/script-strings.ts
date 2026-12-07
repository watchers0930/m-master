// lib/ads/tracking/script-strings.ts — <script> 본문에서 '실제 값으로 쓰이는 문자열'만 뽑는다(주석은 자동 제외).
// 직접 짠 주석 제거기는 정규식/나눗셈·키워드·템플릿·줄 연속에서 같은 계열 결함이 반복됐다(codex 재검토 MED 반복 → 설계 재정비).
// → 검증된 JS 파서 acorn(8.16.0 고정)으로 전체를 해석하며 만든 토큰에서 문자열·템플릿 조각만 모은다. 해석에 실패하면 빈 목록(보수적 — 설치로 보지 않음).
import { parse } from "acorn";
import { parse as parseHtml } from "parse5";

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

type Node = { nodeName: string; attrs?: { name: string; value: string }[]; childNodes?: Node[]; value?: string };
/** HTML 표준의 ASCII 공백만 앞뒤에서 지운다(NBSP 는 공백이 아니다 — 브라우저도 그 타입은 실행하지 않는다). */
const stripAscii = (v: string) => v.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, "");

/**
 * 페이지의 실행되는 스크립트 근거. HTML 은 브라우저와 같은 표준 파서 parse5(8.0.1 고정)로 읽는다 — 정규식으로 읽으면 다른 속성 따옴표 안의
 * type·id 위조, 따옴표 안 '>', 문자 참조, 닫는 태그 없는 입력의 제곱 시간이 났다(codex 재검토 MED). 주석·<template> 안은 자동 제외.
 */
export function scriptEvidence(html: string): ScriptEvidence {
  const tags: string[] = [], strings: string[] = [], dataStrings: string[] = [];
  const visit = (node: Node) => {
    const attr = (name: string) => node.attrs?.find((a) => a.name === name)?.value; // 중복 속성은 파서가 첫 번째만 남긴다(표준)
    if (node.nodeName === "script") {
      const rawType = attr("type");
      const type = rawType === undefined ? "" : stripAscii(rawType).toLowerCase();
      const text = (node.childNodes ?? []).map((c) => c.value ?? "").join("");
      if (JSON_TYPES.has(type)) { if (attr("id") === "__NEXT_DATA__") jsonStrings(text, dataStrings); }
      else if (JS_TYPES.has(type)) {
        tags.push(attr("src") ?? "");
        jsStrings(text, type === "module" ? "module" : "script", strings);
      }
    } else if (node.nodeName === "link" && stripAscii(attr("as") ?? "").toLowerCase() === "script") {
      // Next.js(next/script)는 wcslog.js 를 <link rel="preload" as="script"> 로 싣고 런타임에 실행한다(12-06 실측).
      tags.push(attr("href") ?? "");
    }
    for (const child of node.childNodes ?? []) visit(child);
  };
  visit(parseHtml(html) as unknown as Node);
  return { tags, strings, dataStrings };
}
