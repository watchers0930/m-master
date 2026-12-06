// lib/ads/tracking/js-comments.ts — 인라인 스크립트에서 주석만 정확히 지운다(문자열·템플릿·정규식 안의 // 와 /* 는 그대로).
// 정규식 치환은 'https://…?next=//foo' 같은 문자열을 잘라 정상 설치를 놓치거나, x="x"// … 같은 실제 주석을 남겼다(codex 배포 후 MED 2건).
// 정규식 리터럴 시작은 표준 휴리스틱(앞의 의미 있는 글자가 연산자·여는 괄호·줄 시작일 때)으로 가린다.
const REGEX_PREV = new Set(["", "(", ",", "=", ":", "[", "!", "&", "|", "?", "{", "}", ";", "+", "-", "*", "%", "<", ">", "~", "^"]);

export function stripJsComments(code: string): string {
  let out = "";
  let prev = ""; // 직전 의미 있는(공백 아닌) 글자
  for (let i = 0; i < code.length; ) {
    const c = code[i], n = code[i + 1];
    if (c === "/" && n === "/") { // 줄 주석
      while (i < code.length && code[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && n === "*") { // 블록 주석
      const end = code.indexOf("*/", i + 2);
      i = end < 0 ? code.length : end + 2;
      out += " ";
      continue;
    }
    if (c === '"' || c === "'" || c === "`") { // 문자열·템플릿(이스케이프 포함)
      let j = i + 1;
      while (j < code.length && code[j] !== c) j += code[j] === "\\" ? 2 : 1;
      out += code.slice(i, j + 1);
      i = j + 1; prev = c;
      continue;
    }
    if (c === "/" && REGEX_PREV.has(prev)) { // 정규식 리터럴(문자 클래스 안의 / 포함)
      let j = i + 1, inClass = false;
      while (j < code.length && code[j] !== "\n" && (inClass || code[j] !== "/")) {
        if (code[j] === "\\") j++;
        else if (code[j] === "[") inClass = true;
        else if (code[j] === "]") inClass = false;
        j++;
      }
      out += code.slice(i, j + 1);
      i = j + 1; prev = "/";
      continue;
    }
    out += c;
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  return out;
}
