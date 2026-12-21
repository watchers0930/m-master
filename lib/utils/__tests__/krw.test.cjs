/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require */
// 원화 표시: 원 단위 반올림(12-21 대장 결정 — 대시보드 '3,868.734 원' 결함).
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { krwAmount, formatKrw } = require('../krw.ts');
const { formatKrw: adsKrw } = require('../../api/ads-format.ts');

test('소수 AI 비용은 원 단위로 반올림하고 천 단위 쉼표', () => {
  assert.equal(krwAmount(3868.734), '3,869');
  assert.equal(formatKrw(3868.4), '3,868원');
  assert.equal(formatKrw(0.5), '1원');
  assert.equal(formatKrw(1234567), '1,234,567원');
});

test('0으로 반올림되는 음수는 -0이 아니라 0', () => {
  assert.equal(krwAmount(-0.4), '0');
  assert.equal(formatKrw(0), '0원');
});

test('광고 화면 formatKrw도 같은 규칙, 값 없으면 기존 문구', () => {
  assert.equal(adsKrw(1520.6), '1,521원');
  assert.equal(adsKrw(null), '확인 못 함');
});
