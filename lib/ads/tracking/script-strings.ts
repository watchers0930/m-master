// lib/ads/tracking/script-strings.ts — <script> 본문에서 '실제 값으로 쓰이는 문자열'만 뽑는다(주석은 자동 제외).
// 직접 짠 주석 제거기는 정규식/나눗셈·키워드·템플릿·줄 연속에서 같은 계열 결함이 반복됐다(codex 재검토 MED 반복 → 설계 재정비).
// → 검증된 JS 파서 acorn(8.16.0 고정)으로 전체를 해석하며 만든 토큰에서 문자열·템플릿 조각만 모은다. 해석에 실패하면 빈 목록(보수적 — 설치로 보지 않음).
import { parse } from "acorn";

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

function jsonStrings(text: string, out: string[]): void {
  const walk = (v: unknown) => {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  try { walk(JSON.parse(text)); } catch { /* 형식 오류 — 근거 없음 */ }
}

/** tags·strings 는 '실행되는 스크립트' 근거, dataStrings 는 Next.js 데이터(__NEXT_DATA__)의 문자열 — 키 후보로만 쓰고 스크립트 존재 근거는 아니다. */
export type ScriptEvidence = { tags: string[]; strings: string[]; dataStrings: string[] };

/** 태그의 속성 하나(경계 정확히 — data-type 을 type 으로 읽지 않게, codex MED). */
function attr(openTag: string, name: string): string | null {
  const m = new RegExp(`[\\s"']${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(openTag);
  return m ? (m[1] ?? m[2] ?? m[3] ?? "") : null;
}

/** 페이지의 실행되는 스크립트 근거: 태그 자체(src·preload href)와 본문 문자열 값. */
export function scriptEvidence(html: string): ScriptEvidence {
  const tags: string[] = [], strings: string[] = [], dataStrings: string[] = [];
  for (const m of html.matchAll(/(<script\b[^>]*>)([\s\S]*?)<\/script\s*>/gi)) {
    const type = (attr(m[1], "type") ?? "").trim().toLowerCase();
    // 일반 JSON 은 실행되지 않는다 — Next.js 페이지 데이터(__NEXT_DATA__)만, 그것도 키 후보로만(codex MED: JSON 만으로 '설치됨')
    if (JSON_TYPES.has(type)) { if (attr(m[1], "id") === "__NEXT_DATA__") jsonStrings(m[2], dataStrings); continue; }
    if (!JS_TYPES.has(type)) continue;
    tags.push(m[1]);
    jsStrings(m[2], type === "module" ? "module" : "script", strings);
  }
  // Next.js(next/script)는 wcslog.js 를 <link rel="preload" as="script"> 로 싣고 런타임에 실행한다(12-06 실측).
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) if (/\bas\s*=\s*["']?script\b/i.test(m[0])) tags.push(m[0]);
  return { tags, strings, dataStrings };
}
