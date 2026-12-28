/* eslint-disable @typescript-eslint/no-require-imports */
/* global require */
require('./register.cjs');
require.cache[require.resolve('../../auth.ts')] = { exports: { requireSession: async () => null } };
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { classify, questionTable, emptyCounts } = require('../question-table.ts');
const { verdict, nextAction } = require('../insight.ts');
const { sourceRanking } = require('../source-ranking.ts');
const { overviewSchema, citationListSchema } = require('../../../schemas/visibility-overview.ts');
const { captureReserve } = require('../capture-cost.ts');
const { captureReserveKrw } = require('../budget.ts');

test('classifies normalized aliases including inside words and ignores blanks', () => {
  assert.equal(classify('ＰＨＰ 서비스 추천', ['hp']), 'brand');
  assert.equal(classify('서비스 추천', ['', '  ']), 'service');
  assert.equal(classify('문제 해결', ['']), 'problem');
});
test('aggregates weighted counts before limiting rows and keeps excluded brands out of verdict', () => {
  const qs = [{ id: 'b', query: '브랜드', brandAliases: ['브랜드'], engines: ['chatgpt'], current: true }, ...Array.from({ length: 301 }, (_, i) => ({ id: String(i), query: `문제${i}`, brandAliases: [], engines: ['chatgpt'], current: true })), { id: 's', query: '서비스 추천', brandAliases: [], engines: ['chatgpt'], current: true }];
  const counts = [{ ...emptyCounts(), queryId: 'b', engine: 'chatgpt', attempts: 1, brandExcluded: 1, citationValid: 1, cited: 1 }, { ...emptyCounts(), queryId: '0', engine: 'chatgpt', attempts: 10, mentionValid: 10 }, { ...emptyCounts(), queryId: 's', engine: 'chatgpt', attempts: 1, mentionValid: 1, mentioned: 1 }];
  const result = questionTable(qs, counts);
  assert.equal(result.rows.length, 303); assert.equal(result.groups[2].mentionValid, 10);
  assert.equal(result.groups[0].mentionState, 'excluded');
  assert.equal(verdict(result.groups).sentence, '문제 해결형 질문에서 언급 0 — 언급은 서비스 찾기 질문에서만 확인');
  assert.equal('queryId' in result.rows.find((r) => r.id === 's').cells[0], false);
});
test('ranks normalized sources and selects only current zero questions', () => {
  const sources = sourceRanking([{ url: 'https://BLOG.NAVER.COM/a', domain: null, count: 3 }, { url: 'https://own.example/a', domain: 'own.example', count: 1 }, { url: 'javascript:bad', domain: null, count: 2 }]);
  assert.equal(sources.hosts[0].host, 'blog.naver.com'); assert.equal(sources.own[0].ownCount, 1); assert.equal(sources.excludedItems, 2);
  const counts = { ...emptyCounts(), attempts: 1, mentionValid: 1 };
  assert.equal(nextAction([{ id: 'old', query: 'old', current: false, mentionState: 'zero', totals: counts }, { id: 'new', query: 'new', current: true, mentionState: 'zero', totals: counts }], sources).question.id, 'new');
});
test('strict periods and reserve contract', () => {
  assert.equal(overviewSchema.safeParse({ from: '2026-02-30', to: '2026-03-01' }).success, false);
  assert.equal(overviewSchema.safeParse({ from: '2025-01-01' }).success, false);
  assert.equal(overviewSchema.safeParse({ unknown: 'x' }).success, false);
  assert.equal(citationListSchema.safeParse({ from: '2025-01-01', to: '2025-01-02' }).success, false);
  const reserve = captureReserve(['chatgpt', 'naver_ai_briefing']);
  assert.equal(reserve.totalKrw, captureReserveKrw('chatgpt') + captureReserveKrw('naver_ai_briefing'));
});

test('verdict and next action cover missing, zero and mixed samples', () => {
  const group = (mentionValid, mentioned, mentionState = 'unmeasured') => ({ mentionValid, mentioned, mentionState });
  assert.equal(verdict([group(0, 0), group(0, 0), group(0, 0)]).code, 'no_samples');
  assert.equal(verdict([group(1, 0), group(0, 0), group(1, 0)]).code, 'all_zero');
  assert.equal(verdict([group(0, 0), group(0, 0), group(1, 1)]).code, 'mixed');
  const row = { id: 'q', query: '질문', current: true, mentionState: 'zero', totals: { ...emptyCounts(), mentionValid: 1 } };
  const empty = sourceRanking([]);
  const blog = sourceRanking([{ url: 'https://blog.naver.com/a', domain: null, count: 1 }]);
  const other = sourceRanking([{ url: 'https://example.com/a', domain: null, count: 1 }]);
  assert.equal(nextAction([row], empty).code, 'check_collection');
  assert.equal(nextAction([], blog).code, 'check_collection');
  assert.equal(nextAction([{ ...row, mentionState: 'mentioned' }], blog).code, 'improve_low_rate');
  assert.equal(nextAction([row], blog).code, 'write_blog');
  assert.equal(nextAction([row], other).code, 'check_source');
});

test('source ties are stable and own sources outside the top 50 remain visible', () => {
  const groups = Array.from({ length: 51 }, (_, i) => ({ url: `https://host${String(i).padStart(2, '0')}.example/`, domain: null, count: 2 }));
  groups.push({ url: 'https://own.example/', domain: 'own.example', count: 1 });
  const result = sourceRanking(groups);
  assert.equal(result.hosts.length, 50);
  assert.equal(result.hosts[0].host, 'host00.example');
  assert.equal(result.own[0].host, 'own.example');
  assert.equal(result.own[0].rank, 52);
});

test('period allows 366 inclusive days and rejects 367', () => {
  assert.equal(overviewSchema.safeParse({ from: '2024-01-01', to: '2024-12-31' }).success, true);
  assert.equal(overviewSchema.safeParse({ from: '2024-01-01', to: '2025-01-01' }).success, false);
});

test('할 일 문장 조사: 받침 있으면 을, 없으면 를', () => {
  const { nextAction } = require('../insight.ts');
  const sources = { itemCount: 1, hosts: [{ host: 'blog.naver.com' }] };
  const row = (query) => [{ id: 'q', query, current: true, mentionState: 'zero', totals: { mentionValid: 1 } }];
  assert.match(nextAction(row('전세사기 예방 방법'), sources).sentence, /방법'을 주제로/);
  assert.match(nextAction(row('등기부등본 보는 법'), sources).sentence, /법'을 주제로/);
  assert.match(nextAction(row('전세보증보험 가입 조건'), sources).sentence, /조건'을 주제로/);
  assert.match(nextAction(row('부동산 가계약금 주의사항'), sources).sentence, /주의사항'을 주제로/);
  assert.match(nextAction(row('전세사기대응 앱 비교'), sources).sentence, /비교'를 주제로/);
});
