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

test('빈 새 글 판정 — 12-06 실측 스냅샷(구성요소 허용 목록)', () => {
  const NEW = ['documentTitle', 'text'];
  assert.equal(isEmptyEditor({ title: '', paragraphs: [''], kinds: NEW }), true, '새 글(실측)');
  assert.equal(isEmptyEditor({ title: '점검용임시제목', paragraphs: ['점검용임시본문'], kinds: NEW }), false, '이어쓰기 후(실측)');
  assert.equal(isEmptyEditor({ title: '', paragraphs: ['', '남은본문'], kinds: NEW }), false, '본문만 남음');
  assert.equal(isEmptyEditor({ title: '', paragraphs: [''], kinds: ['documentTitle', 'image'] }), false, '사진만 남은 이어쓰기(codex 3차 HIGH)');
  assert.equal(isEmptyEditor({ title: '', paragraphs: [''], kinds: ['documentTitle', 'text', 'oglink'] }), false, '링크 카드 남음');
  assert.equal(isEmptyEditor({ title: '', paragraphs: [''], kinds: ['documentTitle', 'text', 'text'] }), false, '빈 글 상자라도 여러 개면 이전 내용 흔적');
  assert.equal(isEmptyEditor({ title: null, paragraphs: [], kinds: [] }), false, '제목 영역을 못 읽음 = 확인 불가');
  assert.equal(isEmptyEditor({ title: '', paragraphs: [''], kinds: ['?', 'text'] }), false, '종류를 모르면 비어 있다고 보지 않음');
  assert.equal(isEmptyEditor({ title: '', paragraphs: ['|'], kinds: NEW }), false, "본문이 '|' 하나여도 비어 있지 않음(codex 4차 LOW)");
  assert.equal(isEmptyEditor({ title: '', paragraphs: [], kinds: NEW }), false, '문단을 하나도 못 읽음 = 확인 불가(codex 5차 LOW)');
});

test('게시 흐름: 팝업 처리 → 빈 에디터 확인 → 제목 입력 순서(배선 회귀)', () => {
  const src = fs.readFileSync(path.join(__dirname, '../publish.ts'), 'utf8');
  const a = src.indexOf('await dismissDraftRecoveryPopup(page);'), b = src.indexOf('await assertEditorEmpty(page);'), c = src.indexOf('await fillTitle(page');
  assert.ok(a > 0 && a < b && b < c, `${a} ${b} ${c}`);
  const editor = fs.readFileSync(path.join(__dirname, '../editor.ts'), 'utf8');
  // fillTitle 도 팝업을 닫은 직후·제목 클릭 전에 다시 확인한다(사이 틈 없음)
  const ft = editor.slice(editor.indexOf('export async function fillTitle'));
  const d = ft.indexOf('await dismissDraftRecoveryPopup(page);'), e = ft.indexOf('await assertEditorEmpty(page);'), f = ft.indexOf(".se-section-documentTitle').click()");
  assert.ok(d > 0 && d < e && e < f, `${d} ${e} ${f}`);
  const fn = editor.slice(editor.indexOf('export async function dismissDraftRecoveryPopup'), editor.indexOf('export async function assertEditorEmpty'))
    .replace(/\/\/.*$/gm, '');
  assert.match(fn, /CANCEL_BUTTON/);
  assert.doesNotMatch(fn, /확인|se-popup-button-confirm/);
  assert.doesNotMatch(fn, /\[role="button"\]|, a,/, '버튼 요소만 후보');
});
