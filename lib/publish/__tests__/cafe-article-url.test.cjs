/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require */
// 카페 게시글 주소: 네이버 응답 cafeUrl은 카페 주소 이름('bmicns')이라 그대로 저장하면 안 된다(12-21 운영 결함, 발행 기록 106건).
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
require.cache[require.resolve('../../channel-credentials.ts')] = { exports: { getNaverCafeCreds: async () => null } };
const { cafeArticleUrl } = require('../naver-cafe.ts');

test('카페 주소 이름이면 글 주소로 만든다(운영에서 열리는 형식)', () => {
  assert.equal(cafeArticleUrl('bmicns', '31729777', 133), 'https://cafe.naver.com/bmicns/133');
  assert.equal(cafeArticleUrl('dgonmkt', '31729619', '107'), 'https://cafe.naver.com/dgonmkt/107');
});

test('이미 절대 주소면 그대로, 비었거나 이상한 값이면 카페 번호 형식', () => {
  assert.equal(cafeArticleUrl('https://cafe.naver.com/bmicns/26', '1', 26), 'https://cafe.naver.com/bmicns/26');
  assert.equal(cafeArticleUrl('', '31729777', 5), 'https://cafe.naver.com/ca-fe/cafes/31729777/articles/5');
  assert.equal(cafeArticleUrl('a/b?c', '31729777', 5), 'https://cafe.naver.com/ca-fe/cafes/31729777/articles/5');
});
