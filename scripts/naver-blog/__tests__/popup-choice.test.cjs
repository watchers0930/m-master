/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require */
// 12-06: 이어쓰기 팝업에서 화면 순서상 먼저 나오는 버튼을 눌러, 순서가 바뀌면 '확인'(이어쓰기)이 눌릴 수 있었다.
require('../../../lib/visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pickDismissIndex } = require('../popup-choice.ts');

const RESUME = '작성 중인 글이 있습니다. 6일 오후 8시 26분에 작성중이던 내용이 있습니다. 이어서 작성하시겠습니까?';

test('이어쓰기 팝업: 확인이 앞에 있어도 취소를 누른다', () => {
  assert.equal(pickDismissIndex(RESUME, ['취소', '확인']), 0);
  assert.equal(pickDismissIndex(RESUME, ['확인', '취소']), 1);
  assert.equal(pickDismissIndex(RESUME, [' 확 인 ', '\n취 소\n']), 1);
});

test('새 글 버튼이 있으면 가장 먼저 고른다', () => {
  assert.equal(pickDismissIndex(RESUME, ['이어쓰기', '확인', '새 글 쓰기']), 2);
});

test('이어쓰기 팝업에 안전한 버튼이 없으면 아무것도 누르지 않는다(-1 → Escape)', () => {
  assert.equal(pickDismissIndex(RESUME, ['확인']), -1);
  assert.equal(pickDismissIndex(RESUME, ['이어서 작성']), -1);
  assert.equal(pickDismissIndex(RESUME, []), -1);
});

test('일반 안내 팝업은 닫기 → 확인 → 첫 버튼 순으로 닫는다', () => {
  assert.equal(pickDismissIndex('사진 업로드가 완료되었습니다.', ['확인', '닫기']), 1);
  assert.equal(pickDismissIndex('사진 업로드가 완료되었습니다.', ['자세히', '확인']), 1);
  assert.equal(pickDismissIndex('알림', ['자세히']), 0);
  assert.equal(pickDismissIndex('알림', []), -1);
});
