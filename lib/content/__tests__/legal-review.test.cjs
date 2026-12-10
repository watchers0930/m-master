/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, console */
// 12-10: 법률 문장을 법률 사실표와 대조(AI). 모델 응답은 믿지 않고 걸러 저장, 같은 대조 입력(문장·사실표·모델)은 저장된 결과를 다시 쓴다.
// 적대 검토(12-10) 반영: 판본은 updated_at 이 아니라 입력 해시(승인·발행으로 재과금 금지), 동시 요청은 진행 중 표시로 한 번만.
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');

let row = null; let setting = { brandGuide: { company_name: 'VESTRA', industry: '부동산' } };
let claimRows = 1; const raw = []; const ledger = []; let budgetExceeded = false;
require.cache[require.resolve('../../prisma.ts')] = { exports: { prisma: {
  content: { findFirst: async () => row },
  setting: { findUnique: async () => setting },
  costLedger: { create: async ({ data }) => ledger.push(data) },
  $executeRaw: async (strings, ...values) => {
    const sql = strings.join('?'); raw.push({ sql, values });
    return sql.includes("'{legal_review_pending}'") ? claimRows : 1;
  },
} } };
require.cache[require.resolve('../../auth.ts')] = { exports: { requireSession: async () => { throw Error('unused'); } } };
require.cache[require.resolve('../../cost/budget.ts')] = { exports: { isBudgetExceeded: async () => budgetExceeded } };
require.cache[require.resolve('../../claude/chat.ts')] = { exports: {
  getClient: () => { throw Error('AI 키 없음'); },
  toChatUsage: u => ({ prompt_tokens: u?.prompt_tokens ?? 0, completion_tokens: u?.completion_tokens ?? 0, total_tokens: u?.total_tokens ?? 0 }),
} };
const { reviewLegalSentences, LEGAL_REVIEW_MODEL } = require('../legal-review.ts');
const { runLegalReview, legalReviewVersion } = require('../legal-review-store.ts');
const { JEONSE_LEGAL_FACTS } = require('../legal-facts.ts');
const { factCheckResultSchema } = require('../../../schemas/content-fact-check.ts');

const S = ['전세권 설정은 필수입니다.', '반드시 확인하세요.'];
const ok = (i, s = S) => ({ i, head: s[i].slice(0, 10), verdict: 'ok', fact_ids: [], reason: '', fix: '' });
const fakeLlm = (items, calls = []) => ({ chat: { completions: { create: async (body, opts) => {
  calls.push({ body, opts });
  return { usage: { prompt_tokens: 1000, completion_tokens: 200 }, choices: [{ message: { content: JSON.stringify({ items }) } }] };
} } } });
const conflict0 = { i: 0, head: '전세권 설정은 필', verdict: 'conflict', fact_ids: ['D1'], reason: 'r', fix: 'f' };
const baseFc = { unsupported_numbers: [], forbidden_hits: [], warnings: [], error: null, legal_claims: S.map(s => ({ text: '전세권', sentence: s })) };
const V = legalReviewVersion(S, JEONSE_LEGAL_FACTS, LEGAL_REVIEW_MODEL);

test('모델 응답을 걸러 받는다: ok·범위 밖·중복 번호 버림, 문장은 서버 원문, 모르는 항목 id 제거, 긴 글 자름', async () => {
  const calls = [];
  const { items, usage } = await reviewLegalSentences(fakeLlm([
    { ...conflict0, fact_ids: ['D1', 'Z9', 'D1'], reason: 'x'.repeat(900) },
    { ...conflict0, verdict: 'not_covered' },
    ok(1),
    { ...conflict0, i: 9 },
  ], calls), S, JEONSE_LEGAL_FACTS);
  assert.equal(items.length, 1);
  assert.equal(items[0].sentence, S[0]);
  assert.deepEqual(items[0].fact_ids, ['D1']);
  assert.equal(items[0].reason.length, 400);
  assert.equal(usage.prompt_tokens, 1000);
  assert.equal(calls[0].body.model, LEGAL_REVIEW_MODEL);
  assert.equal(calls[0].body.response_format.type, 'json_schema');
  assert.equal(calls[0].opts.maxRetries, 0, '재시도 끔(중복 과금 방지)');
});

test('번호를 밀어 다른 문장에 판정을 붙이거나, 판정을 빠뜨리거나, 형식이 깨지면 실패(‘어긋남 없음’으로 보이지 않게)', async () => {
  await assert.rejects(reviewLegalSentences(fakeLlm([{ ...conflict0, i: 1 }, ok(0)]), S, JEONSE_LEGAL_FACTS), /legal_review_misaligned/);
  await assert.rejects(reviewLegalSentences(fakeLlm([ok(0)]), S, JEONSE_LEGAL_FACTS), /legal_review_incomplete/);
  const broken = { chat: { completions: { create: async () => ({ choices: [{ message: { content: '{"items":[{"i":"a"}]}' } }] }) } } };
  await assert.rejects(reviewLegalSentences(broken, S, JEONSE_LEGAL_FACTS), /legal_review_invalid_output/);
});

test('대조: 진행 중 표시를 먼저 잡고(같은 문장 목록 조건), 결과 저장과 함께 표시를 지우고, 비용을 기록한다', async () => {
  raw.length = 0; ledger.length = 0; claimRows = 1;
  row = { factCheck: baseFc };
  const review = await runLegalReview('owner1', 'c1', fakeLlm([conflict0, ok(1)]));
  assert.equal(review.version, V);
  assert.equal(review.checked, 2);
  assert.equal(review.items.length, 1);
  assert.equal(raw.length, 2);
  assert.match(raw[0].sql, /legal_review_pending/);
  assert.match(raw[0].sql, /fact_check -> 'legal_claims' = \?::jsonb/);
  assert.match(raw[1].sql, /- 'legal_review_pending'/);
  assert.match(raw[1].sql, /fact_check -> 'legal_claims' = \?::jsonb/);
  assert.ok(raw.every(r => r.values.includes('owner1')), '본인 글만');
  assert.ok(!raw.some(r => /updated_at/.test(r.sql)), '판본에 updated_at 을 쓰지 않는다');
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].contentId, 'c1');
  assert.ok(factCheckResultSchema.safeParse({ ...baseFc, legal_review: review }).success, '저장 형식이 검증 스키마를 통과');
});

test('같은 대조 입력이면 저장된 결과를 쓴다 — 승인·발행으로 updated_at 이 바뀌어도, AI 키가 없어도', async () => {
  const calls = [];
  const saved = { version: V, model: LEGAL_REVIEW_MODEL, checked_at: '2026-12-10T05:00:00.000Z', checked: 2, items: [] };
  row = { updatedAt: new Date(), factCheck: { ...baseFc, legal_review: saved } };
  assert.deepEqual(await runLegalReview('owner1', 'c1'), saved, 'llm 인자 없이(키 없음)도 저장된 결과');
  assert.deepEqual(await runLegalReview('owner1', 'c1', fakeLlm([], calls)), saved);
  assert.equal(calls.length, 0);
  // 사실표나 문장이 바뀌면(해시가 달라지면) 다시 대조
  row = { factCheck: { ...baseFc, legal_review: { ...saved, version: 'old' } } };
  await runLegalReview('owner1', 'c1', fakeLlm([conflict0, ok(1)], calls));
  assert.equal(calls.length, 1);
});

test('다른 요청이 대조 중이면(진행 중 표시를 못 잡으면) AI 를 부르지 않고 409', async () => {
  const calls = []; claimRows = 0; ledger.length = 0;
  row = { factCheck: baseFc };
  await assert.rejects(runLegalReview('o', 'c', fakeLlm([conflict0, ok(1)], calls)), e => e.status === 409 && e.code === 'legal_review_in_progress');
  assert.equal(calls.length, 0);
  assert.equal(ledger.length, 0);
  claimRows = 1;
});

test('법률 문장이 없거나, 법률 사실표가 없는 업종이거나, 검사 기록이 깨졌으면 부르지 않고 null', async () => {
  const calls = [];
  row = { factCheck: { ...baseFc, legal_claims: [] } };
  assert.equal(await runLegalReview('o', 'c', fakeLlm([], calls)), null);
  row = { factCheck: { broken: true } };
  assert.equal(await runLegalReview('o', 'c', fakeLlm([], calls)), null);
  row = { factCheck: baseFc }; setting = { brandGuide: { company_name: '카페온', industry: '외식' } };
  assert.equal(await runLegalReview('o', 'c', fakeLlm([], calls)), null);
  setting = { brandGuide: { company_name: 'VESTRA', industry: '부동산' } };
  assert.equal(calls.length, 0);
});

test('남의 글·없는 글은 404, 예산 초과는 429, AI 장애는 503 + 진행 중 표시 해제(원장 없음)', async () => {
  row = null;
  await assert.rejects(runLegalReview('o', 'c', fakeLlm([])), e => e.status === 404);
  row = { factCheck: baseFc }; budgetExceeded = true;
  await assert.rejects(runLegalReview('o', 'c', fakeLlm([])), e => e.status === 429);
  budgetExceeded = false; ledger.length = 0; raw.length = 0;
  const broken = { chat: { completions: { create: async () => { throw new Error('timeout'); } } } };
  await assert.rejects(runLegalReview('o', 'c', broken), e => e.status === 503 && e.code === 'legal_review_unavailable');
  assert.equal(ledger.length, 0);
  assert.match(raw.at(-1).sql, /fact_check - 'legal_review_pending'/, '실패하면 진행 중 표시를 지운다');
});

test('AI 실패 로그에 원인(상태·코드·메시지)을 남긴다 — 12-10 크레딧 소진이 type "Error" 로만 남았다', async () => {
  row = { factCheck: baseFc }; budgetExceeded = false;
  const quota = Object.assign(new Error('429 You exceeded your current quota'), { name: 'RateLimitError', status: 429, code: 'insufficient_quota', headers: { secret: 'x' } });
  const logs = [];
  const orig = console.error; console.error = (...a) => logs.push(a);
  try {
    await assert.rejects(runLegalReview('o', 'c', { chat: { completions: { create: async () => { throw quota; } } } }), e => e.status === 503);
  } finally { console.error = orig; }
  assert.deepEqual(logs.at(-1), ['[legal-review] 대조 실패', { type: 'RateLimitError', status: 429, code: 'insufficient_quota', message: '429 You exceeded your current quota' }]);
});

test('실패 로그의 메시지에서 API 키 조각은 가린다(401 메시지는 가린 키 일부를 싣는다)', async () => {
  row = { factCheck: baseFc }; budgetExceeded = false;
  const auth = Object.assign(new Error('401 Incorrect API key provided: sk-proj-****abcd.'), { name: 'AuthenticationError', status: 401 });
  const logs = [];
  const orig = console.error; console.error = (...a) => logs.push(a);
  try { await assert.rejects(runLegalReview('o', 'c', { chat: { completions: { create: async () => { throw auth; } } } })); } finally { console.error = orig; }
  assert.equal(logs.at(-1)[1].message, '401 Incorrect API key provided: sk-***.');
});
