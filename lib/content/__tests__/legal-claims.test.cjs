/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, __dirname */
// 12-10 운영: 12-11 글 초안의 법률 오류 4건을 AI 검수가 법률 92점으로 통과시켰다 → 법률 설명 문장을 짚어 사람 검토로 보낸다.
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { findLegalClaims } = require('../legal-claims.ts');
const { checkContentFacts, requiresFactReview } = require('../fact-check.ts');
const { toFactCheckView } = require('../../../hooks/useFactCheckView.ts');

const draft = readFileSync(join(__dirname, 'fixtures/legal-errors-draft-20261210.md'), 'utf8');

test('실제 문제 초안: 법률 오류 문장 4종을 모두 짚는다(맞고 틀림 판정 없이 표시)', () => {
  const claims = findLegalClaims(draft);
  const has = frag => claims.some(c => c.sentence.includes(frag));
  assert.ok(has('임대인의 동의 하에 세무서를 방문하여'), '미납국세 열람(동의 필요로만 설명)');
  assert.ok(has('전세권 설정은 주택임대차보호법에 따라 확정일자가'), '전세권·확정일자 혼동');
  assert.ok(has('임차권등기는 주택임대차보호법에 의해 보장되며'), '임차권등기 시점');
  assert.ok(has('계약갱신청구권 등을 명기하여'), '조문 인용');
  assert.equal(claims.find(c => c.sentence.includes('계약갱신청구권')).text.replace(/\s/g, ''), '제6조의3', '조문 번호를 표식으로');
});

test('흔한 말(방법·해법·근저당 확인)은 법률 표시가 아니다', () => {
  assert.deepEqual(findLegalClaims('등기부등본을 떼어 근저당 설정 여부를 확인하는 방법을 정리했습니다. 해법은 간단합니다.'), []);
  assert.deepEqual(findLegalClaims('## 등기부 확인 방법\n문법과 해법을 정리합니다.'), []);
});

test('같은 문장은 한 번만, 최대 40건', () => {
  assert.equal(findLegalClaims('확정일자와 대항력을 함께 받습니다.\n확정일자와 대항력을 함께 받습니다.').length, 1);
  assert.equal(findLegalClaims(Array.from({ length: 60 }, (_, i) => `확정일자 설명 문장 ${i}번입니다.`).join('\n')).length, 40);
});

test('사실 검사 결과에 법률 표시가 들어가고 검토 대기로 보내며, 화면 목록에 "법률 확인"으로 나온다', () => {
  const result = checkContentFacts({ text: draft, evidence: '', topic: '집주인 세금 체납', brandGuide: {} });
  assert.ok(result.legal_claims.length >= 4);
  assert.equal(requiresFactReview(result), true);
  const view = toFactCheckView(result);
  assert.equal(view.state, 'checked');
  assert.ok(view.issues.filter(i => i.kind === 'legal').length >= 4);
  // 숫자가 없는 법률 문장만으로도 검토 대기 — 숫자 검사와 섞이지 않게 따로 본다(되돌리면 실패하는지 확인한 테스트)
  const legalOnly = checkContentFacts({ text: '전세권 설정은 확정일자가 부여되어 다른 권리보다 우선합니다.', evidence: '', topic: '전세권', brandGuide: {} });
  assert.deepEqual([legalOnly.unsupported_numbers.length, legalOnly.forbidden_hits.length, legalOnly.legal_claims.length], [0, 0, 1]);
  assert.equal(requiresFactReview(legalOnly), true, '법률 문장만 있어도 검토 대기');
  const plain = checkContentFacts({ text: '등기부를 확인하세요.', evidence: '', topic: '등기부', brandGuide: {} });
  assert.equal(plain.legal_claims, undefined, '법률 문장이 없으면 항목 자체가 없다(옛 기록 형식 유지)');
  assert.equal(requiresFactReview(plain), false);
});

test('문장 앞 숫자는 목록 번호(1. 2) + 공백)일 때만 지운다 — 연도·금액은 남긴다(12-10 운영 "2023년"→"년" 거짓 지적)', () => {
  const s = (t) => findLegalClaims(t).map(c => c.sentence);
  assert.deepEqual(s('2023년 4월 18일 이후 맺는 계약부터는 납세증명서를 제시해야 합니다.'), ['2023년 4월 18일 이후 맺는 계약부터는 납세증명서를 제시해야 합니다.']);
  assert.deepEqual(s('1. 확정일자를 받으세요'), ['확정일자를 받으세요']);
  assert.deepEqual(s('- 2) 전입신고를 하세요'), ['전입신고를 하세요']);
  assert.deepEqual(s('## 3. 임차권등기 시점'), ['임차권등기 시점']);
  assert.deepEqual(s('1.5배 넘는 보증금은 확정일자로도 위험합니다'), ['1.5배 넘는 보증금은 확정일자로도 위험합니다']);
  assert.deepEqual(s('**1.** 확정일자를 받으세요'), ['확정일자를 받으세요'], '굵게 쓴 번호(독립 검토 MED)');
  assert.deepEqual(s('1.확정일자를 받으세요'), ['확정일자를 받으세요'], '번호 뒤 공백 없음');
  assert.deepEqual(s('12.31.까지 전입신고를 하세요'), ['12.31.까지 전입신고를 하세요']);
});

test('태그는 숫자·금지 주장 검사는 받지만 법률 문장으로 잡히지 않는다(12-10 운영: 태그 줄이 대조 AI 로 넘어감)', () => {
  const r = checkContentFacts({ text: '제목\n\n본문입니다.', tags: ['전세권설정등기', '임차권등기', '3억'], evidence: '', topic: '', keywords: [], brandGuide: {} });
  assert.equal(r.legal_claims, undefined);
  assert.ok(r.unsupported_numbers.some(n => n.text.includes('3억')), '태그 숫자는 여전히 검사');
});
