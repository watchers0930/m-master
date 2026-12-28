/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require */
// 컨설팅 재설계 화면 규칙(설계 규칙 §5.1~5.3, §6.2 선택): 기본 선택·실패 안내·비용·신선도·카드 상태.
require('../../../../lib/visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
require.extensions['.tsx'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }, fileName: file,
}).outputText, file);
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { resolveReportId } = require('../hooks/use-report-selection.ts');
const { failureGuide } = require('../failure-guide.ts');
const { costText, evidenceValueText, formatKst, freshnessDetail, reportTime } = require('../weekly-text.ts');
const { LatestAttemptBanner } = require('../components/LatestAttemptBanner.tsx');
const { ReportHistory } = require('../components/ReportHistory.tsx');
const { WeeklyReviewCard } = require('../components/weekly/WeeklyReviewCard.tsx');

const render = (C, props) => renderToStaticMarkup(React.createElement(C, props));
const row = (o) => ({ id: 'r', domainId: 'd', status: 'completed', failCode: null, model: 'gpt-4o', createdAt: '2026-11-22T15:59:00Z', generatedAt: '2026-11-22T16:00:00Z', summaryLine: null, cost: { state: 'settled', krw: 0 }, ...o });

test('선택: 사용자·딥링크 우선, 없으면 최신 완료, 최신 실패는 기본이 아니다', () => {
  const pins = { latestCompleted: row({ id: 'done' }), latestAttempt: row({ id: 'fail', status: 'failed' }) };
  assert.equal(resolveReportId('link', pins), 'link');
  assert.equal(resolveReportId(null, pins), 'done');
  assert.equal(resolveReportId(null, { ...pins, latestCompleted: null }), null);
  assert.equal(resolveReportId(null, null), null);
});

test('실패 안내: 미확정은 코드가 없어도 재생성을 막고, 모르는 코드는 원인을 단정하지 않는다', () => {
  assert.match(failureGuide('uncertain', null), /새로 생성하지 말고/);
  assert.match(failureGuide('failed', 'request_rejected'), /예약이 해제/);
  assert.match(failureGuide('failed', 'toString'), /^완료되지 않았습니다/);
  assert.equal(failureGuide('completed', null), null);
});

test('비용: 0원·예약 해제·미확정·장부 처리액을 구분한다', () => {
  const texts = [{ state: 'settled', krw: 0 }, { state: 'not_charged' }, { state: 'unconfirmed' }, { state: 'booked_estimate', krw: 32 }, { state: 'pending' }].map(costText);
  assert.equal(texts[0], '0원');
  assert.match(texts[3], /^32원.*미확인/);
  assert.equal(new Set(texts).size, 5);
});

test('시각은 KST, 없는 값은 0이 아니라 —', () => {
  assert.equal(formatKst('2026-11-22T16:00:00Z'), '2026-11-23 01:00');
  assert.equal(formatKst('x'), '—');
  assert.match(reportTime(row({ status: 'failed', generatedAt: null })), /^요청 /);
  assert.equal(evidenceValueText({ value: null, unit: '건' }), '—');
  assert.equal(evidenceValueText({ value: 0, unit: '건' }), '0건');
  assert.equal(freshnessDetail({ source: 'geo', state: 'never_collected', observedAt: null, ageDays: null, newerAttempt: null }), null);
});

test('최신 시도 띠: 완료면 없고, 이미 선택했으면 버튼을 숨긴다', () => {
  const failed = row({ id: 'f', status: 'failed', failCode: 'llm_failed', generatedAt: null });
  assert.equal(render(LatestAttemptBanner, { attempt: row({}), activeId: null, onSelect() {} }), '');
  assert.match(render(LatestAttemptBanner, { attempt: failed, activeId: 'x', onSelect() {} }), /자세히 보기/);
  assert.doesNotMatch(render(LatestAttemptBanner, { attempt: failed, activeId: 'f', onSelect() {} }), /자세히 보기/);
});

test('이력: 완료인데 요약이 없으면 알리고, 미완료 행에는 요약 자리가 없다', () => {
  const html = (r) => render(ReportHistory, { reports: [r], loading: false, error: null, hasMore: false, fetchingMore: false, activeId: null, onSelect() {}, onLoadMore() {}, onRetry() {} });
  assert.match(html(row({})), /요약 없음/);
  assert.doesNotMatch(html(row({ status: 'failed' })), /요약 없음/);
  assert.doesNotMatch(html(row({ summaryLine: '<img src=x>' })), /<img/);
});

test('주간 카드: 로딩과 오류에서는 판단을 만들지 않는다', () => {
  const card = (query) => render(WeeklyReviewCard, { query: { data: undefined, error: null, isFetching: false, refetch() {}, ...query }, onPrint() {}, printDisabled: true });
  assert.match(card({ isFetching: true }), /불러오는 중/);
  const failed = card({ error: new Error('처리 실패') });
  assert.match(failed, /처리 실패/);
  assert.doesNotMatch(failed, /이번 주 할 일/);
});
