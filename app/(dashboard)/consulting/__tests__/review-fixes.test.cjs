/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, global, setTimeout, URL */
// 교차 리뷰 회귀: 딥링크 전환(실제 훅 마운트)·주간 재조회 실패 표시·관측일 KST·예산 해석.
// jsdom 없이 훅만 돌린다 — null 을 그리는 컴포넌트라 컨테이너는 이벤트 등록만 받으면 된다.
require('../../../../lib/visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
require.extensions['.tsx'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }, fileName: file,
}).outputText, file);

const store = new Map();
const noop = () => {};
const document = { nodeType: 9, addEventListener: noop, removeEventListener: noop, activeElement: null };
global.window = { document, HTMLIFrameElement: class {}, addEventListener: noop, removeEventListener: noop, localStorage: {
  getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k),
} };
global.document = document;
global.IS_REACT_ACT_ENVIRONMENT = true;
const container = () => ({ nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: document, addEventListener: noop, removeEventListener: noop, textContent: '', firstChild: null, lastChild: null });

const React = require('react');
const { createRoot } = require('react-dom/client');
const { renderToStaticMarkup } = require('react-dom/server');
const { QueryClient, QueryClientProvider } = require('@tanstack/react-query');
const { useConsultingDomain } = require('../hooks/use-consulting-domain.ts');
const { useReportSelection } = require('../hooks/use-report-selection.ts');
const { parseBudget } = require('../hooks/use-report-generation.ts');
const { formatKstDate, periodText } = require('../weekly-text.ts');
const { GenerationPanel } = require('../components/GenerationPanel.tsx');
const { ReportHeader } = require('../components/ReportHeader.tsx');

const DOMAINS = ['A', 'B', 'C'].map((id) => ({ id, url: `${id}.test`, market: 'ko-KR' }));
global.fetch = async (url) => {
  const id = new URL(url, 'https://app.test').searchParams.get('domainId');
  return { ok: true, redirected: false, status: 200, json: async () => ({ data: { items: id ? DOMAINS.filter((d) => d.id === id) : DOMAINS, nextCursor: null } }) };
};
const pins = { latestCompleted: { id: 'latest' }, latestAttempt: null };

/** page.tsx 와 같은 방식으로 두 훅을 엮어 마운트한다 */
async function mount(t, first) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const root = createRoot(container());
  const seen = { domains: [] };
  function Probe({ d, r }) {
    const domain = useConsultingDomain(d, r);
    const selection = useReportSelection({ domainId: domain.selectedId, requestedDomainId: d, requestedReportId: r, pins });
    Object.assign(seen, { domain, selection });
    seen.domains.push(domain.selectedId);
    return null;
  }
  const settle = () => React.act(async () => { await new Promise((ok) => setTimeout(ok, 20)); });
  const go = async (d, r) => {
    await React.act(async () => root.render(React.createElement(QueryClientProvider, { client }, React.createElement(Probe, { d, r }))));
    await settle();
  };
  t.after(async () => { await React.act(async () => root.unmount()); client.clear(); });
  await go(...first);
  const pick = (id) => React.act(async () => { seen.domain.select(id); seen.selection.clear(); });
  const at = () => [seen.domain.selectedId, seen.selection.activeId];
  return { go, pick, at, seen };
}

test('딥링크: 리포트 ID 가 같아도 도메인이 바뀌면 다시 적용한다', async (t) => {
  const h = await mount(t, ['A', 'R']);
  assert.deepEqual(h.at(), ['A', 'R']);
  await h.go('B', 'R');
  assert.deepEqual(h.at(), ['B', 'R']);
  await h.go('A', 'S');
  assert.deepEqual(h.at(), ['A', 'S']);
  await h.go('B', null);
  assert.deepEqual(h.at(), ['B', 'latest']);
});

test('딥링크: 직접 고른 도메인은 리포트를 비우고, 이후 링크 이동은 링크의 도메인으로 돌아간다', async (t) => {
  const h = await mount(t, ['A', 'R']);
  await h.pick('C');
  assert.deepEqual(h.at(), ['C', 'latest']);
  await h.go('A', 'S');
  assert.deepEqual(h.at(), ['A', 'S']);
});

test('딥링크: 같은 도메인에서 리포트만 바뀌면 도메인 선택을 비우지 않는다', async (t) => {
  const h = await mount(t, ['A', 'R']);
  h.seen.domains.length = 0;
  await h.go('A', 'S');
  assert.deepEqual(h.at(), ['A', 'S']);
  assert.ok(h.seen.domains.every((id) => id === 'A'));
});

test('도메인 전환 뒤 늦게 온 생성 응답은 버린다', async (t) => {
  const h = await mount(t, ['A', null]);
  await h.go('B', 'R');
  await React.act(async () => h.seen.selection.acceptPending('late', 'A'));
  assert.deepEqual(h.at(), ['B', 'R']);
});

const review = { reserveKrw: 32, freshness: [{ source: 'seo', state: 'fresh', observedAt: '2026-12-27T16:00:00Z', ageDays: 0, newerAttempt: null }] };
const panel = (props) => renderToStaticMarkup(React.createElement(QueryClientProvider, { client: new QueryClient() },
  React.createElement(GenerationPanel, { domainId: 'A', market: 'ko-KR', canWrite: true, review, reviewLoading: false, reviewFailed: false, onReport: noop, onPendingReport: noop, ...props })));

test('생성 패널: 재조회가 실패하면 남은 값을 현재 값처럼 보여주지 않는다', () => {
  assert.match(panel({}), /예약 기준액 32원/);
  assert.doesNotMatch(panel({}), /이전 조회 결과/);
  const failed = panel({ reviewFailed: true });
  assert.match(failed, /예약 기준액 확인하지 못함/);
  assert.doesNotMatch(failed, /32원/);
  assert.match(failed, /이전 조회 결과/);
  assert.match(panel({ review: null, reviewLoading: true }), /예약 기준액 확인 중/);
  const none = panel({ review: null, reviewFailed: true });
  assert.match(none, /확인하지 못함/);
  assert.doesNotMatch(none, /이전 조회 결과/);
});

test('관측일은 KST, 기간의 양 끝은 달력 날짜 그대로', () => {
  assert.equal(formatKstDate('2026-11-22T14:59:59Z'), '2026-11-22');
  assert.equal(formatKstDate('2026-11-22T15:00:00Z'), '2026-11-23');
  assert.equal(formatKstDate(null), '—');
  assert.equal(periodText({ from: '2026-10-24T00:00:00.000Z', to: '2026-11-22T23:59:59.999Z' }), '2026-10-24 ~ 2026-11-22');
  assert.equal(periodText({ from: '2026-11-22T16:00:00Z', to: '2026-11-22T16:00:00Z' }), '2026-11-23 ~ 2026-11-23');
  assert.equal(periodText({ from: '2026-11', to: '2026-11' }), '2026-11 ~ 2026-11');
  const html = renderToStaticMarkup(React.createElement(ReportHeader, { domainUrl: null, pollExhausted: false, report: {
    status: 'completed', market: 'ko-KR', model: 'm', createdAt: '2026-11-22T15:59:00Z', generatedAt: '2026-11-22T16:00:00Z', failCode: null,
    range: { from: '2026-10-23T00:00:00.000Z', to: '2026-11-21T23:59:59.999Z' }, cost: { state: 'settled', krw: 1 }, limitations: [],
    sourceStatus: [{ source: 'seo', status: 'available', observedAt: '2026-11-22T16:00:00Z', reason: null }] } }));
  assert.match(html, /수집됨 · 2026-11-23/);
  assert.match(html, /2026-10-23 ~ 2026-11-21/);
});

test('예산: 빈 입력은 미입력, 숫자가 없는 입력은 0 이 아니라 오류', () => {
  assert.equal(parseBudget('  ', 'KRW'), null);
  assert.deepEqual(parseBudget('3,000,000', 'KRW'), { amount: 3000000, currency: 'KRW' });
  assert.deepEqual(parseBudget('0', 'KRW'), { amount: 0, currency: 'KRW' });
  for (const bad of [',', '-1', '1.5', '1e6', '0x10', '삼백만', '9'.repeat(20)]) assert.equal(parseBudget(bad, 'KRW'), 'invalid', bad);
});
