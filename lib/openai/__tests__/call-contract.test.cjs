/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, __dirname */
// 계약 게이트: 운영 코드의 모든 chat.completions.create 호출은 작업 종류 표(lib/openai/models.ts chatParams)를 거친다.
// 12-14 독립 검토 L4 — 진단 스크립트가 옛 계약(model+max_tokens)으로 남아 있던 것을 이 게이트가 없어서 놓쳤다.
const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '../../..');
// 법률 대조는 생성과 다른 별도 검수 모델(gpt-5.5, lib/content/legal-review.ts)이라 표 밖에 둔다.
const ALLOWED_DIRECT = new Set(['lib/content/legal-review.ts']);

function sources(dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(entry => {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) return /node_modules|__tests__|\.next/.test(entry.name) ? [] : sources(rel);
    return /\.(ts|tsx)$/.test(entry.name) ? [rel] : [];
  });
}

/** 호출 지점마다 create( 뒤 첫 인자 객체 텍스트(괄호 짝 기준, 문자열 안 괄호는 무시). */
function calls(src) {
  const out = [];
  for (let at = src.indexOf('completions.create('); at >= 0; at = src.indexOf('completions.create(', at + 1)) {
    let i = src.indexOf('(', at) + 1, depth = 1, quote = null;
    const start = i;
    for (; i < src.length && depth > 0; i++) {
      const c = src[i];
      if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
      if (c === '"' || c === "'" || c === '`') quote = c;
      else if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c)) depth--;
    }
    out.push(src.slice(start, i - 1));
  }
  return out;
}

test('모든 OpenAI 채팅 호출이 chatParams 를 거치고, 도구 호출은 도구 가드를 켠다', () => {
  const files = ['lib', 'app', 'scripts'].flatMap(sources);
  let checked = 0;
  for (const file of files) {
    if (ALLOWED_DIRECT.has(file)) continue;
    for (const body of calls(fs.readFileSync(path.join(root, file), 'utf8'))) {
      checked++;
      assert.match(body, /chatParams\(/, `${file}: 모델을 직접 적지 말고 chatParams(작업 종류)로 호출하세요`);
      assert.doesNotMatch(body, /\bmax_tokens\s*:/, `${file}: 추론 모델은 max_tokens 대신 chatParams 의 max_completion_tokens`);
      if (/\btools\s*:/.test(body)) assert.match(body, /tools:\s*true/, `${file}: 도구 호출은 chatParams(..., { tools: true }) 로 가드를 켜세요`);
    }
  }
  assert.ok(checked >= 12, `호출 지점을 너무 적게 찾았습니다(${checked}) — 검사기가 깨졌을 수 있습니다`);
});
