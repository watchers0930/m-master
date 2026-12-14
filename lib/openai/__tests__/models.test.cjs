/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require */
// 작업 종류별 모델 표(lib/openai/models.ts) — 12-14 실측한 OpenAI 호출 규칙을 고정한다.
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test'), assert = require('node:assert/strict');
const { AI_TASKS, chatParams, modelKrw, REASONING_HEADROOM_TOKENS } = require('../models.ts');

test('도구 호출·판정은 루나 + 추론 강도 none(솔은 Chat Completions 도구 호출 불가 — 12-14 실측 400)', () => {
  for (const task of ['tool', 'mechanical']) assert.deepEqual(AI_TASKS[task], { model: 'gpt-6-luna', effort: 'none' });
  assert.equal(AI_TASKS.analysis.model, 'gpt-6.2-sol');
});

test('추론이 켜진 작업은 max_completion_tokens 에 여유분을 더하고 temperature 를 넣지 않는다(솔은 기본값 1만 허용)', () => {
  const p = chatParams('analysis', { maxOutput: 10000, temperature: 0.2 });
  assert.equal(p.model, 'gpt-6.2-sol');
  assert.equal(p.max_completion_tokens, 10000 + REASONING_HEADROOM_TOKENS);
  assert.equal('temperature' in p, false);
  assert.equal('max_tokens' in p, false);
});

test('추론 강도 none 이면 출력 상한 그대로, temperature 는 넘긴 경우에만', () => {
  assert.deepEqual(chatParams('mechanical', { maxOutput: 400 }), { model: 'gpt-6-luna', reasoning_effort: 'none', max_completion_tokens: 400 });
  assert.equal(chatParams('mechanical', { maxOutput: 300, temperature: 0 }).temperature, 0);
});

test('비용은 실제 모델 단가로, 표에 없는 모델은 0원으로 새지 않고 던진다', () => {
  assert.equal(modelKrw('gpt-6.2-sol', 1_000_000, 0), 2800);   // $2 × 1400
  assert.equal(modelKrw('gpt-6-luna', 0, 1_000_000), 700);     // $0.5 × 1400
  assert.equal(modelKrw('gpt-6-luna', 100, 50), 1);            // 1원 미만도 올림(0원 기록 금지)
  assert.throws(() => modelKrw('gpt-9-unknown', 1, 1), /unknown_model_price/);
});

test('추론이 켜진 작업에 도구 호출을 붙이면 즉시 던진다(Chat Completions 400 을 운영 전에 막는다)', () => {
  assert.throws(() => chatParams('analysis', { maxOutput: 100, tools: true }), /tools_require_effort_none/);
  assert.doesNotThrow(() => chatParams('tool', { maxOutput: 100, tools: true }));
});

test('잘린·빈 원고는 실패로 던진다', () => {
  const { assertCompleteDraft } = require('../models.ts');
  assert.throws(() => assertCompleteDraft('length', 'x'.repeat(5000)), /generation_truncated/);
  assert.throws(() => assertCompleteDraft('stop', '  짧음  '), /generation_empty/);
  assert.doesNotThrow(() => assertCompleteDraft('stop', '가'.repeat(300)));
});
