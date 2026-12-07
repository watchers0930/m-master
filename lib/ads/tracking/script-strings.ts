// lib/ads/tracking/script-strings.ts — <script> 본문에서 '실제 값으로 쓰이는 문자열'만 뽑는다(주석은 자동 제외).
// 직접 짠 주석 제거기는 정규식/나눗셈·키워드·템플릿·줄 연속에서 같은 계열 결함이 반복됐다(codex 재검토 MED 반복 → 설계 재정비).
// → 검증된 JS 파서 acorn(8.16.0 고정)으로 전체를 해석하며 만든 토큰에서 문자열·템플릿 조각만 모은다. 해석에 실패하면 빈 목록(보수적 — 설치로 보지 않음).
import { parse } from "acorn";

/** JS 로 실행되는 스크립트 종류(type 이 없거나 이것들). JSON 데이터 스크립트는 따로 읽는다. ld+json·text/plain·템플릿은 제외. */
const JS_TYPES = new Set(["", "text/javascript", "application/javascript", "module", "text/ecmascript", "application/ecmascript"]);
const JSON_TYPES = new Set(["application/json"]);

type Tok = { type: { label: string }; value?: unknown };
/** 전체 파서가 만든 토큰만 쓴다 — 토크나이저 단독은 정규식/나눗셈 문맥을 짐작해 o.if() / 2, for await (…) /re/ 에서 틀렸다. */
function jsStrings(code: string): string[] {
  for (const sourceType of ["script", "module"] as const) {
    const out: string[] = [];
    try {
      parse(code, {
        ecmaVersion: "latest", sourceType, allowHashBang: true, allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true,
        onToken: (t) => { const tok = t as unknown as Tok; if ((tok.type.label === "string" || tok.type.label === "template") && typeof tok.value === "string") out.push(tok.value); },
      });
      return out;
    } catch { /* 다음 방식으로 다시 */ }
  }
  return []; // 문법 오류 — 이 스크립트의 문자열은 근거로 쓰지 않는다
}

function jsonStrings(text: string): string[] {
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  try { walk(JSON.parse(text)); } catch { return []; }
  return out;
}

export type ScriptEvidence = { tags: string[]; strings: string[] };

/** 페이지의 실행되는 스크립트 근거: 태그 자체(src·preload href)와 본문 문자열 값. */
export function scriptEvidence(html: string): ScriptEvidence {
  const tags: string[] = [], strings: string[] = [];
  for (const m of html.matchAll(/(<script\b[^>]*>)([\s\S]*?)<\/script\s*>/gi)) {
    const type = (/\btype\s*=\s*["']?([^"'\s>]+)/i.exec(m[1])?.[1] ?? "").toLowerCase();
    if (JSON_TYPES.has(type)) { strings.push(...jsonStrings(m[2])); continue; }
    if (!JS_TYPES.has(type)) continue;
    tags.push(m[1]);
    strings.push(...jsStrings(m[2]));
  }
  // Next.js(next/script)는 wcslog.js 를 <link rel="preload" as="script"> 로 싣고 런타임에 실행한다(12-06 실측).
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) if (/\bas\s*=\s*["']?script\b/i.test(m[0])) tags.push(m[0]);
  return { tags, strings };
}
