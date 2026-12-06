/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, __dirname */
// 12-06: 이어쓰기 팝업에서 화면 순서상 먼저 나오는 버튼을 눌러, 순서가 바뀌면 '확인'(이어쓰기)이 눌릴 수 있었다.
// 재설계(codex HIGH): '확인'은 어떤 팝업에서도 누르지 않고, 새 글·취소·닫기만 문구로 찾아 누른다.
require('../../../lib/visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { SAFE_BUTTON_WORDS, buttonTextPattern } = require('../popup-choice.ts');

const pick = (labels) => {
  for (const w of SAFE_BUTTON_WORDS) { const i = labels.findIndex((l) => buttonTextPattern(w).test(l)); if (i >= 0) return i; }
  return -1;
};

test('확인·이어쓰기 문구는 어떤 패턴에도 걸리지 않는다', () => {
  for (const label of ['확인', ' 확 인 ', '이어서 작성', '이어쓰기', '불러오기', 'OK'])
    assert.equal(SAFE_BUTTON_WORDS.some((w) => buttonTextPattern(w).test(label)), false, label);
});

test('취소·닫기·새 글은 공백이 끼어도 찾는다', () => {
  assert.ok(buttonTextPattern('취소').test('\n취 소\n'));
  assert.ok(buttonTextPattern('닫기').test('팝업 닫기'));
  assert.ok(buttonTextPattern('새글').test('새 글 쓰기'));
});

test('우선순위: 새 글 > 취소 > 닫기, 확인이 앞에 있어도 고르지 않는다', () => {
  assert.equal(pick(['확인', '취소']), 1);
  assert.equal(pick(['이어쓰기', '확인', '새 글 쓰기', '취소']), 2);
  assert.equal(pick(['확인', '닫기']), 1);
  assert.equal(pick(['확인']), -1);
});

test('editor.ts 는 우선순위 문구로만 누르고 확인 문구를 다루지 않는다(배선 회귀)', () => {
  const src = fs.readFileSync(path.join(__dirname, '../editor.ts'), 'utf8');
  const fn = src.slice(src.indexOf('export async function dismissDraftRecoveryPopup'), src.indexOf('export async function fillTitle'))
    .replace(/\/\/.*$/gm, ''); // 주석 제외
  assert.match(fn, /for \(const word of SAFE_BUTTON_WORDS\)/);
  assert.match(fn, /buttonTextPattern\(word\)/);
  assert.doesNotMatch(fn, /확인/);
  assert.doesNotMatch(fn, /candidates\[0\]|querySelectorAll<HTMLElement>\([^)]*\)\[/);
});
