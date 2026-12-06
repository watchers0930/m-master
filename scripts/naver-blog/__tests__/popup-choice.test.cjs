/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, __dirname */
// 12-06: 이어쓰기 팝업에서 화면 순서상 먼저 나오는 버튼을 눌러, 순서가 바뀌면 '확인'(이어쓰기)이 눌릴 수 있었다.
// codex HIGH 2회 → 재설계: 버튼 선택(취소 클래스·정확 일치)과 별개로, 입력 직전에 에디터가 빈 새 글인지 확인한다.
require('../../../lib/visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { SAFE_BUTTON_WORDS, CANCEL_BUTTON, buttonTextPattern, isEmptyEditor } = require('../popup-choice.ts');

const safe = (label) => SAFE_BUTTON_WORDS.some((w) => buttonTextPattern(w).test(label));

test('버튼 글자 전체가 정확히 일치할 때만 누른다(부분 일치·확인 금지)', () => {
  for (const label of ['취소', ' 취 소 ', '닫기', '새 글', '새 글 쓰기', '새글작성']) assert.ok(safe(label), label);
  for (const label of ['확인', '취소하지 않고 이어쓰기', '확인 취소', '팝업 닫기 후 이어쓰기', '이어서 작성', '새 글은 나중에'])
    assert.equal(safe(label), false, label);
});

test('취소 버튼은 실측 클래스로 특정한다', () => {
  assert.equal(CANCEL_BUTTON, 'button.se-popup-button-cancel');
});

test('빈 새 글 판정 — 12-06 실측 스냅샷', () => {
  assert.equal(isEmptyEditor({ title: '', body: '', components: 2 }), true, '새 글(자리표시자 제외)');
  assert.equal(isEmptyEditor({ title: '점검용임시제목', body: '점검용임시본문', components: 2 }), false, '이어쓰기 후');
  assert.equal(isEmptyEditor({ title: '', body: '|남은본문', components: 2 }), false, '본문만 남음');
  assert.equal(isEmptyEditor({ title: '', body: '', components: 3 }), false, '사진 등 구성요소가 남음');
  assert.equal(isEmptyEditor({ title: null, body: '', components: 0 }), false, '제목 영역을 못 읽음 = 확인 불가');
});

test('게시 흐름: 팝업 처리 → 빈 에디터 확인 → 제목 입력 순서(배선 회귀)', () => {
  const src = fs.readFileSync(path.join(__dirname, '../publish.ts'), 'utf8');
  const a = src.indexOf('await dismissDraftRecoveryPopup(page);'), b = src.indexOf('await assertEditorEmpty(page);'), c = src.indexOf('await fillTitle(page');
  assert.ok(a > 0 && a < b && b < c, `${a} ${b} ${c}`);
  const editor = fs.readFileSync(path.join(__dirname, '../editor.ts'), 'utf8');
  const fn = editor.slice(editor.indexOf('export async function dismissDraftRecoveryPopup'), editor.indexOf('export async function assertEditorEmpty'))
    .replace(/\/\/.*$/gm, '');
  assert.match(fn, /CANCEL_BUTTON/);
  assert.doesNotMatch(fn, /확인|se-popup-button-confirm/);
  assert.doesNotMatch(fn, /\[role="button"\]|, a,/, '버튼 요소만 후보');
});
