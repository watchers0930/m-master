// lib/ads/tracking/js-comments.ts — 인라인 스크립트에서 주석만 정확히 지운다(문자열·템플릿·정규식 안의 // 와 /* 는 그대로).
// 정규식 치환은 'https://…?next=//foo' 같은 문자열을 잘라 정상 설치를 놓치거나 x="x"// … 같은 실제 주석을 남겼고,
// '직전 글자'만 보는 구분은 x++ / 2, return /[/*]/, `${ /*…*/ }`, CR·U+2028 줄 끝에서 틀렸다(codex 배포 후 MED).
// → 직전 '토큰 종류'로 정규식과 나눗셈을 가르고(키워드 뒤는 정규식, 값·)·]·후치 ++/-- 뒤는 나눗셈), 템플릿 ${} 는 코드로 다시 읽는다.
const LINE_END = new RegExp("[\\n\\r\\u2028\\u2029]"); // 줄 끝 4종(LF·CR·U+2028·U+2029)
const REGEX_AFTER_WORD = new Set(["return", "typeof", "case", "do", "else", "in", "of", "new", "delete", "void", "throw", "yield", "await", "instanceof"]);
const isIdent = (c: string) => /[\w$]/.test(c);

/** 주석을 지운 코드. 닫히지 않은 문자열·템플릿은 끝까지 문자열로 본다(문법 오류 입력). */
export function stripJsComments(code: string): string {
  let i = 0;
  // prev: 직전 의미 있는 토큰이 '값'(나눗셈이 올 자리)이면 true, 연산자·여는 괄호·키워드·시작이면 false(정규식이 올 자리)
  const scan = (stopAtBrace: boolean): string => {
    let out = "", prevValue = false, depth = 0, lastWord = "";
    // 여는 괄호마다 '조건 괄호(if·while·for·with 뒤)'인지 기억 — 조건 괄호가 닫힌 뒤의 / 는 정규식이다(if (x) /re/.test(…), codex MED)
    const parens: boolean[] = [];
    while (i < code.length) {
      const c = code[i], n = code[i + 1];
      if (stopAtBrace) {
        if (c === "{") depth++;
        if (c === "}") { if (depth === 0) return out; depth--; }
      }
      if (c === "/" && n === "/") { while (i < code.length && !LINE_END.test(code[i])) i++; continue; }
      if (c === "/" && n === "*") { const end = code.indexOf("*/", i + 2); i = end < 0 ? code.length : end + 2; out += " "; continue; }
      if (c === '"' || c === "'") {
        let j = i + 1;
        while (j < code.length && code[j] !== c && !LINE_END.test(code[j])) j += code[j] === "\\" ? 2 : 1;
        out += code.slice(i, j + 1); i = j + 1; prevValue = true; continue;
      }
      if (c === "`") { out += template(); prevValue = true; continue; }
      if (c === "/" && !prevValue) { // 정규식 리터럴(문자 클래스 안의 / 포함)
        let j = i + 1, inClass = false;
        while (j < code.length && !LINE_END.test(code[j]) && (inClass || code[j] !== "/")) {
          if (code[j] === "\\") j++;
          else if (code[j] === "[") inClass = true;
          else if (code[j] === "]") inClass = false;
          j++;
        }
        j++;
        while (j < code.length && /[a-z]/i.test(code[j])) j++; // 플래그
        out += code.slice(i, j); i = j; prevValue = true; continue;
      }
      if (isIdent(c)) {
        let j = i; while (j < code.length && isIdent(code[j])) j++;
        const word = code.slice(i, j);
        out += word; i = j; prevValue = !REGEX_AFTER_WORD.has(word); lastWord = word; continue;
      }
      if ((c === "+" || c === "-") && n === c) { out += c + n; i += 2; continue; } // ++/-- 는 앞의 값 여부를 그대로(후치면 값 유지)
      out += c; i++;
      if (/\s/.test(c)) continue;
      if (c === "(") parens.push(["if", "while", "for", "with"].includes(lastWord));
      if (c === ")") { prevValue = !parens.pop(); lastWord = ""; continue; }
      lastWord = "";
      prevValue = c === "]";
    }
    return out;
  };
  // 여는 백틱부터 닫는 백틱까지 — ${ … } 안은 코드로 다시 읽는다(중첩 템플릿 포함)
  const template = (): string => {
    let out = "`"; i++;
    while (i < code.length && code[i] !== "`") {
      if (code[i] === "\\") { out += code.slice(i, i + 2); i += 2; continue; }
      if (code[i] === "$" && code[i + 1] === "{") { out += "${"; i += 2; out += scan(true); if (code[i] === "}") { out += "}"; i++; } continue; }
      out += code[i]; i++;
    }
    if (i < code.length) { out += "`"; i++; }
    return out;
  };
  return scan(false);
}
