/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require */
// 4.5단계 설치 코드: 공식 가이드(05 T1·T2, 01 2.4.1) 형식 — 공통 먼저, type 코드명, 구매는 value 필수, 테스트는 test_ 접두사.
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildInstallSnippets } = require('../tracking/snippet.ts');
const { CONVERSION_TYPES } = require('../tracking/spec.ts');

test('공식 전환 유형 24종 + 사용자정의 10종', () => {
  assert.equal(CONVERSION_TYPES.length, 34);
  assert.equal(new Set(CONVERSION_TYPES.map((t) => t.code)).size, 34);
});

test('공통 스크립트: wcslog.js → wa → inflow → wcs_do 순서', () => {
  const s = buildInstallSnippets({ wcsKey: 's_125a653948c7', rootDomain: 'vestra.ai.kr', types: [], test: false });
  const c = s.common;
  const order = ['wcs.naver.net/wcslog.js', 'wcs_add["wa"] = "s_125a653948c7"', 'wcs.inflow("vestra.ai.kr")', 'wcs_do()'].map((x) => c.indexOf(x));
  assert.ok(order.every((i, k) => i >= 0 && (k === 0 || i > order[k - 1])), String(order));
  assert.deepEqual(s.conversions, []);
});

test('전환 코드: 테스트 모드는 test_ 접두사, 실제 모드는 코드명 그대로, 구매는 금액 줄, 모르는 유형은 뺀다', () => {
  const t = buildInstallSnippets({ wcsKey: 's_125a653948c7', rootDomain: 'vestra.ai.kr', types: ['sign_up', 'purchase', 'nope'], test: true });
  assert.deepEqual(t.conversions.map((c) => c.code), ['sign_up', 'purchase']);
  assert.match(t.conversions[0].snippet, /_conv\.type = "test_sign_up";/);
  assert.match(t.conversions[1].snippet, /_conv\.value = /);
  const real = buildInstallSnippets({ wcsKey: 's_125a653948c7', rootDomain: 'vestra.ai.kr', types: ['sign_up'], test: false });
  assert.match(real.conversions[0].snippet, /_conv\.type = "sign_up";/);
  assert.ok(real.conversions[0].snippet.indexOf('wcs.trans(_conv)') > real.conversions[0].snippet.indexOf('_conv.type'));
});

test('키·도메인 형식이 틀리면 코드를 만들지 않는다(스크립트 주입 방지)', () => {
  assert.throws(() => buildInstallSnippets({ wcsKey: 's_x"; alert(1); "', rootDomain: 'a.com', types: [], test: true }));
  assert.throws(() => buildInstallSnippets({ wcsKey: 's_125a653948c7', rootDomain: 'a.com");alert(1);("', types: [], test: true }));
});
