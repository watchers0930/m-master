/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require */
// 12-10: 법률 설명의 근거를 조문 원문 대조본(법률 사실표)으로 준다. 표는 부동산 계정에만 들어가고, 표의 조문 번호·기간·금액은 근거로 인정한다.
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Buffer } = require('node:buffer');
const { JEONSE_LEGAL_FACTS, legalFactsFor } = require('../legal-facts.ts');
const { buildFactPolicy } = require('../../claude/fact-policy.ts');
const { checkContentFacts } = require('../fact-check.ts');

const VESTRA = { company_name: 'VESTRA', industry: '부동산' };
const OTHER = { company_name: '카페온', industry: '외식' };
const SENTENCE = '보증금이 1천만 원을 넘으면 임대차 시작일까지 동의 없이 열람할 수 있습니다(국세징수법 제109조). 신고한 국세는 30일이 지나야 나옵니다.';
const check = guide => checkContentFacts({ text: SENTENCE, evidence: '', topic: '집주인 세금 체납', keywords: [], brandGuide: guide });

test('항목마다 조문 근거·출처(law.go.kr)·시행일·확인일이 있다', () => {
  assert.ok(JEONSE_LEGAL_FACTS.length >= 13);
  for (const f of JEONSE_LEGAL_FACTS) {
    assert.match(f.basis, /법.*제\s*\d+\s*조/u, f.id);
    assert.ok(f.source.startsWith('https://www.law.go.kr/법령/'), f.id);
    assert.match(f.effectiveDate, /^\d{4}-\d{2}-\d{2}$/u, f.id);
    assert.match(f.verifiedAt, /^\d{4}-\d{2}-\d{2}$/u, f.id);
  }
  assert.equal(new Set(JEONSE_LEGAL_FACTS.map(f => f.id)).size, JEONSE_LEGAL_FACTS.length);
});

test('12-10 실제 오류를 바로잡는 문장이 표에 있다(되돌리면 실패)', () => {
  const all = JEONSE_LEGAL_FACTS.map(f => `${f.text} ${f.caution ?? ''}`).join('\n');
  assert.ok(all.includes('1천만 원을 넘으면') && all.includes('동의 없이도'), '동의 없는 열람');
  assert.ok(all.includes('전세권이 확정일자로 보호된다고 쓰지 않는다'), '전세권·확정일자 혼동');
  assert.ok(all.includes('임대차가 끝난 후 보증금이 반환되지 않으면'), '임차권등기 시점');
  assert.ok(all.includes('계약서에 적지 않아도 생긴다'), '갱신요구권');
});

test('부동산 계정(VESTRA)에만 생성 근거로 들어가고, 다른 업종에는 넣지 않는다', () => {
  const p = buildFactPolicy(VESTRA);
  assert.ok(p.includes('법률 사실표'));
  assert.ok(p.includes('국세징수법 제109조 제1항·제2항'));
  assert.ok(!p.includes('law.go.kr'), '출처 주소는 감사용 — 프롬프트에 넣지 않는다');
  assert.ok(Buffer.byteLength(p, 'utf8') < 16000, '프롬프트 길이 상한');
  assert.ok(!buildFactPolicy(OTHER).includes('법률 사실표'));
  assert.equal(legalFactsFor({ industry: '부동산 중개' }).length, JEONSE_LEGAL_FACTS.length);
  assert.equal(legalFactsFor({}).length, 0);
});

test('표의 기간·금액·조문 번호는 근거로 인정(부동산 계정), 다른 업종은 그대로 검토 대기', () => {
  assert.deepEqual(check(VESTRA).unsupported_numbers, []);
  const other = check(OTHER).unsupported_numbers.map(n => n.text);
  assert.ok(other.length >= 2, `다른 업종은 근거 없음: ${other}`);
  // 법률 문장은 여전히 사람 확인 표시가 붙는다(표 근거와 별개)
  assert.ok((check(VESTRA).legal_claims ?? []).length > 0);
});
