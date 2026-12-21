/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require */
// 상단바 제목(pageTitle): 사이드바 메뉴와 같은 표(nav.ts)에서 경로 단위로 가장 길게 일치하는 이름.
// 2026-12-21 결함: SEO 진단·컨설팅·과금 등 6개 화면 상단바가 '대시보드'로 나왔다(제목표가 메뉴와 따로 있었음).
require('../../../lib/visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { NAV, pageTitle } = require('../nav.ts');

test('결함이었던 화면은 메뉴 이름으로 나온다', () => {
  assert.equal(pageTitle('/seo-audit'), 'SEO 진단');
  assert.equal(pageTitle('/consulting'), '마케팅 컨설팅');
  assert.equal(pageTitle('/billing'), '과금/플랜');
  assert.equal(pageTitle('/editor'), '문서 편집기');
  assert.equal(pageTitle('/planner'), '월간 일정');
  assert.equal(pageTitle('/home'), '대시보드');
});

test('하위 화면은 가장 길게 일치하는 항목(등록 순서와 무관)', () => {
  assert.equal(pageTitle('/consulting/board'), '실행 보드');
  assert.equal(pageTitle('/ads/proposals/abc'), '광고 제안');
  assert.equal(pageTitle('/ads/accounts'), '광고 계정');
  assert.equal(pageTitle('/editor/new'), '문서 편집기');
  assert.equal(pageTitle('/ab-test/abc'), 'A/B 테스트');
});

test('제목이 메뉴 글자와 다른 항목은 기존 표시 유지', () => {
  assert.equal(pageTitle('/ads'), '네이버 검색광고');
  assert.equal(pageTitle('/rag'), 'RAG 지식베이스');
});

test('경로 경계: 접두어만 같은 주소는 일치로 보지 않고, 표에 없으면 중립 제목', () => {
  assert.equal(pageTitle('/adsx'), 'MINTEQ');
  assert.equal(pageTitle('/editor-x'), 'MINTEQ');
  assert.equal(pageTitle('/'), 'MINTEQ');
});

test('표의 모든 항목이 자기 경로에서 자기 이름을 낸다', () => {
  for (const [href, entry] of Object.entries(NAV)) assert.equal(pageTitle(href), entry.title ?? entry.label, href);
});
