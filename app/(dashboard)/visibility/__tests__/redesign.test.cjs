/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, global, setTimeout, URL, URLSearchParams */
// AI 가시성 재설계 화면 규칙(설계 규칙 §5·§6.2): 셀 상태 · 비율 · 축 · 기간 · 세션 만료 · 범위 상태 · 비용 문구 · 표 표시.
require('../../../../lib/visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');
require.extensions['.tsx'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }, fileName: file,
}).outputText, file);

// 딥링크(?domainId=)를 테스트가 바꿀 수 있게 useSearchParams만 대체한다
let search = '';
const load = Module._load;
Module._load = function (id, ...rest) {
  return id === 'next/navigation' ? { useSearchParams: () => new URLSearchParams(search) } : load.call(this, id, ...rest);
};

const noop = () => {};
const document = { nodeType: 9, addEventListener: noop, removeEventListener: noop, activeElement: null };
global.window = { document, HTMLIFrameElement: class {}, addEventListener: noop, removeEventListener: noop };
global.document = document;
global.IS_REACT_ACT_ENVIRONMENT = true;
const container = () => ({ nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: document, addEventListener: noop, removeEventListener: noop, textContent: '', firstChild: null, lastChild: null });

const React = require('react');
const { createRoot } = require('react-dom/client');
const { renderToStaticMarkup } = require('react-dom/server');
const { QueryClient, QueryClientProvider } = require('@tanstack/react-query');
const T = require('../visibility-text.ts');
const { formatRate } = require('../constants.ts');
const { axisMax, axisTicks } = require('../chart-scale.ts');
const api = require('../api.ts');
const { useVisibilityScope } = require('../hooks/use-visibility-scope.ts');
const { useQuestionList } = require('../hooks/use-question-list.ts');
const { AiInflowCard } = require('../components/AiInflowCard.tsx');
const { QueryManager } = require('../components/QueryManager.tsx');
const { QueryListNotice } = require('../components/QueryListNotice.tsx');
const { QuestionTable } = require('../components/QuestionTable.tsx');
const { SourceRanking } = require('../components/SourceRanking.tsx');
const { NextAction } = require('../components/NextAction.tsx');
const { SovTrendChart } = require('../components/SovTrendChart.tsx');
const { VerdictSection } = require('../components/VerdictSection.tsx');

const h = React.createElement;
const render = (el) => renderToStaticMarkup(el);
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const counts = (o) => ({ attempts: 0, mentioned: 0, mentionValid: 0, cited: 0, citationValid: 0, brandExcluded: 0, unresolved: 0, noResult: 0, failed: 0, pending: 0, ...o });
const engine = (id, o) => ({ engine: id, configured: true, ...counts(o) });

test('셀 문구: 유효 표본이 없으면 이유를 우선순위대로 적고 0으로 쓰지 않는다', () => {
  const all = { brandExcluded: 1, unresolved: 1, pending: 1, failed: 1, noResult: 1 };
  const order = [['brandExcluded', '평가 제외'], ['unresolved', '판정 불가'], ['pending', '판정 대기'], ['failed', '수집 실패'], ['noResult', 'AI 답변 없음']];
  for (const [key, label] of order) {
    assert.equal(T.sampleText(counts({ attempts: 9, ...all })).mention, label);
    delete all[key];
  }
  assert.deepEqual(T.sampleText(counts({})), { mention: '미수집', citation: '측정 없음', rest: [] });
  assert.deepEqual(T.sampleText(counts({ mentionValid: 15, mentioned: 1, citationValid: 14, cited: 2, noResult: 3 })), { mention: '1/15', citation: '2/14', rest: ['AI 답변 없음 3건'] });
  // 브랜드 질문: 언급은 제외여도 인용은 읽는다
  assert.deepEqual(T.sampleText(counts({ brandExcluded: 24, citationValid: 24, cited: 14, noResult: 8 })), { mention: '평가 제외', citation: '14/24', rest: ['AI 답변 없음 8건'] });
});

test('비율: 반올림으로 0%·100%가 되는 값을 구분한다', () => {
  assert.deepEqual([null, 0, 0.004, 0.01, 0.5833, 0.99, 0.996, 1].map(formatRate), ['—', '0%', '1% 미만', '1%', '58%', '99%', '99% 초과', '100%']);
  assert.equal(T.rateWithSamples(1 / 3, 3), '33% (1/3)');
  assert.equal(T.rateWithSamples(null, 0), '측정 없음');
});

test('추세 축: 최댓값을 덮는 가장 작은 단계, 모두 0이면 10%', () => {
  const cases = [[[], 0.1], [[0, null], 0.1], [[0.03], 0.1], [[0.1], 0.1], [[0.1001], 0.2], [[0.05, 0.4], 0.4], [[0.41], 0.6], [[0.8], 0.8], [[0.81], 1], [[1], 1]];
  for (const [values, expected] of cases) assert.equal(axisMax(values), expected);
  assert.deepEqual(axisTicks(0.1), [0, 0.05, 0.1]);
});

test('추세 차트: 점이 하나여도 그리고 값과 표본을 표로 제공한다', () => {
  const html = render(h(SovTrendChart, { from: '2026-11-28', to: '2026-12-27', trend: [{ date: '2026-12-21', sov: 0.05, citationRate: null, validSamples: 20, citationValidSamples: 0 }] }));
  assert.equal((html.match(/<circle/g) ?? []).length, 1);
  assert.match(text(html), /5% \(1\/20\)/);
  assert.match(text(html), /측정 없음/);
  assert.match(html, /세로축 0~10%/);
});

test('기간: 보낼 수 없는 값을 막고, 오늘까지 늘릴 때 366일을 넘지 않는다', () => {
  const today = '2026-12-28';
  assert.equal(T.rangeProblem('2026-11-28', '2026-12-28', today), null);
  assert.equal(T.rangeProblem('2025-12-28', today, today), null); // 366일
  for (const [from, to] of [['', today], [today, ''], ['2026-12-20', '2026-12-10'], ['2026-12-20', '2026-12-29'], ['2025-12-27', today], ['0002-12-01', today]]) assert.ok(T.rangeProblem(from, to, today), `${from}~${to}`);
  assert.deepEqual(T.extendToToday('2026-11-28', today), { from: '2026-11-28', to: today });
  const wide = T.extendToToday('2025-01-01', today);
  assert.deepEqual(wide, { from: '2025-12-28', to: today });
  assert.equal(T.rangeProblem(wide.from, wide.to, today), null);
});

test('비용: 예약액은 서버 값, 평균은 대상 엔진 모두 기록이 있을 때만', () => {
  const q = { engines: ['chatgpt', 'naver_ai_briefing'], captureReserve: { totalKrw: 1050, byEngine: [] } };
  const cost = (e, averageKrw) => ({ engine: e, averageKrw, samples: 3 });
  assert.equal(T.captureCostText(q, null).reserve, '예산 예약 참고액 1,050원 · 실제 청구액 및 상한 아님');
  assert.equal(T.captureCostText(q, null).actual, '실제 예상 비용 확인 불가');
  assert.equal(T.captureCostText(q, [cost('chatgpt', 1.68)]).actual, '실제 예상 비용 확인 불가');
  // 무료 엔진의 0원도 기록이다
  assert.equal(T.captureCostText(q, [cost('chatgpt', 1.68), cost('naver_ai_briefing', 0)]).actual, '최근 30일 공급사 비용 평균 약 2원(판정 모델 비용 제외)');
});

const reply = (body, extra = {}) => ({ ok: true, redirected: false, status: 200, json: async () => body, ...extra });

test('API: 세션 만료(이동·HTML·data 없음)는 401, 기간은 고른 경우에만 보낸다', async () => {
  const expired = (e) => e.status === 401 && e.code === 'unauthorized' && /로그인이 만료/.test(e.message);
  const filters = { market: 'ko-KR', queryId: null, domainId: null, engine: null };
  for (const res of [reply({}, { redirected: true }), reply(null, { json: async () => { throw new SyntaxError('html'); } }), reply({})]) {
    global.fetch = async () => res;
    await assert.rejects(api.fetchOverview({ ...filters, range: null }), expired);
    await assert.rejects(api.listVisibilityQueries(), expired);
  }
  global.fetch = async () => reply({ error: { code: 'not_found', message: '없음' } }, { ok: false, status: 404 });
  await assert.rejects(api.fetchOverview({ ...filters, range: null }), (e) => e.status === 404 && e.message === '없음');

  const urls = [];
  global.fetch = async (url) => { urls.push(new URL(url, 'http://x')); return reply({ data: { items: [], nextCursor: null } }); };
  await api.fetchOverview({ ...filters, range: null });
  await api.fetchOverview({ ...filters, engine: 'gemini', range: { from: '2026-12-01', to: '2026-12-02' } });
  await api.fetchCitations({ ...filters, from: '2026-12-01', to: '2026-12-02' }, 'CUR');
  assert.deepEqual(urls.map((u) => Object.fromEntries(u.searchParams)), [
    { market: 'ko-KR' },
    { market: 'ko-KR', engine: 'gemini', from: '2026-12-01', to: '2026-12-02' },
    { market: 'ko-KR', from: '2026-12-01', to: '2026-12-02', limit: '100', cursor: 'CUR' },
  ]);
});

async function mountScope(t, initial, initialComplete = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const root = createRoot(container());
  const seen = { history: [] };
  let queries = initial, complete = initialComplete;
  const Probe = () => { seen.now = useVisibilityScope(queries, complete); seen.history.push(seen.now); return null; };
  // 렌더와 대기를 나눈다 — 조회는 첫 act가 끝나 effect가 실행된 뒤에 시작된다
  const draw = async () => {
    await React.act(async () => root.render(h(QueryClientProvider, { client }, h(Probe))));
    await React.act(async () => { await new Promise((ok) => setTimeout(ok, 20)); });
  };
  t.after(async () => { await React.act(async () => root.unmount()); client.clear(); search = ''; });
  await draw();
  return { seen, draw, setQueries: (next, all = true) => { queries = next; complete = all; return draw(); }, act: async (fn) => { await React.act(async () => fn(seen.now)); await draw(); } };
}
const query = (id, o) => ({ id, market: 'ko-KR', domainId: null, ...o });

test('범위: 삭제·이동된 질문은 필터가 풀리고, 시장을 되돌려도 되살아나지 않는다', async (t) => {
  const m = await mountScope(t, [query('a'), query('b')]);
  assert.equal(m.seen.now.ready, true);
  await m.act((s) => s.update({ queryId: 'a', engine: 'naver_ai_briefing' }));
  assert.equal(m.seen.now.filters.queryId, 'a');
  await m.act((s) => s.update({ market: 'en-US' }));
  assert.deepEqual([m.seen.now.filters.queryId, m.seen.now.filters.engine], [null, null]);
  await m.act((s) => s.update({ market: 'ko-KR' }));
  assert.deepEqual([m.seen.now.filters.queryId, m.seen.now.filters.engine], [null, null]);
  await m.act((s) => s.update({ queryId: 'b' }));
  await m.setQueries([query('a')]);
  assert.equal(m.seen.now.filters.queryId, null);
});

test('범위: 밖으로 나갔다 돌아온 질문은 다시 골라지지 않는다(시장·도메인)', async (t) => {
  const m = await mountScope(t, [query('a')]);
  await m.act((s) => s.update({ queryId: 'a' }));
  await m.setQueries([query('a', { market: 'en-US' })]);
  assert.equal(m.seen.now.filters.queryId, null);
  await m.setQueries([query('a')]);
  assert.equal(m.seen.now.filters.queryId, null);

  search = 'domainId=d1';
  global.fetch = async () => reply({ data: [{ id: 'd1', url: 'vestra.ai.kr', market: 'ko-KR' }] });
  const d = await mountScope(t, [query('b', { domainId: 'd1' })]);
  await d.act((s) => s.update({ queryId: 'b' }));
  assert.equal(d.seen.now.filters.queryId, 'b');
  await d.setQueries([query('b', { domainId: 'd2' })]);
  await d.setQueries([query('b', { domainId: 'd1' })]);
  assert.equal(d.seen.now.filters.queryId, null);
});

test('범위: 덜 불러온 목록에서 밀려난 질문은 유지하고, 삭제·시장 변경이면 푼다', async (t) => {
  const m = await mountScope(t, [query('a'), query('b')], false);
  await m.act((s) => s.update({ queryId: 'b' }));
  await m.setQueries([query('new'), query('a')], false);
  assert.equal(m.seen.now.filters.queryId, 'b');
  assert.deepEqual(m.seen.now.scopedQueries.map((q) => q.id), ['b', 'new', 'a']); // 선택 목록에도 남아야 한다
  await m.act((s) => s.update({ engine: 'gemini' }));
  assert.equal(m.seen.now.filters.queryId, 'b');
  await m.act((s) => s.forget('a'));
  assert.equal(m.seen.now.filters.queryId, 'b');
  await m.act((s) => s.forget('b'));
  assert.deepEqual([m.seen.now.filters.queryId, m.seen.now.filters.engine], [null, 'gemini']);
  await m.act((s) => s.update({ queryId: 'a' }));
  await m.act((s) => s.update({ market: 'en-US' }));
  await m.act((s) => s.update({ market: 'ko-KR' }));
  assert.equal(m.seen.now.filters.queryId, null);
});

// 서버 페이지를 흉내 낸다. fail에 든 커서('' = 첫 페이지)는 500
async function mountList(t, pages) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const root = createRoot(container());
  const server = { pages, fail: new Set(), calls: [], now: null, client };
  global.fetch = async (url) => {
    const cursor = new URL(url, 'http://x').searchParams.get('cursor') ?? '';
    server.calls.push(cursor);
    await new Promise((ok) => setTimeout(ok, 5));
    if (server.fail.has(cursor)) return reply({ error: { code: 'internal_error', message: '서버 오류' } }, { ok: false, status: 500 });
    const i = Number(cursor || 0);
    return reply({ data: server.pages[i], nextCursor: i + 1 < server.pages.length ? String(i + 1) : null, engineCosts: null });
  };
  const Probe = () => { server.now = useQuestionList(); return null; };
  const wait = (ms = 60) => React.act(async () => { await new Promise((ok) => setTimeout(ok, ms)); });
  t.after(async () => { await React.act(async () => root.unmount()); client.clear(); });
  await React.act(async () => root.render(h(QueryClientProvider, { client }, h(Probe))));
  await wait();
  server.act = async (fn) => { await React.act(async () => { fn(server.now); }); await wait(); };
  return server;
}
const ids = (s) => s.now.queries.map((q) => q.id);

test('질문 목록: 필터에서는 범위에 맞는 질문이 나올 때까지, 관리에서는 한 페이지씩 잇는다', async (t) => {
  const us = (id) => query(id, { market: 'en-US' });
  const s = await mountList(t, [[query('a')], [us('b')], [us('c')], [query('d')], [query('e')]]);
  assert.deepEqual([ids(s), s.now.complete, s.now.hasMore], [['a'], false, true]);
  await s.act((l) => l.loadMore());
  assert.deepEqual(s.calls, ['', '1']);
  await s.act((l) => l.loadMore((q) => q.market === 'ko-KR'));
  assert.deepEqual([ids(s), s.calls], [['a', 'b', 'c', 'd'], ['', '1', '2', '3']]);
  await s.act((l) => l.loadMore((q) => q.market === 'en-GB')); // 맞는 질문이 없으면 끝에서 멈춘다
  assert.deepEqual([s.now.complete, s.now.hasMore, s.calls.length], [true, false, 5]);
});

test('질문 목록: 추가·갱신 실패를 구분하고 불러온 질문은 유지한다', async (t) => {
  const s = await mountList(t, [[query('a')], [query('b')], [query('c')]]);
  s.fail.add('1');
  await s.act((l) => l.loadMore());
  assert.deepEqual([ids(s), s.now.notice, s.now.error], [['a'], { kind: 'more', message: '서버 오류' }, null]);
  s.fail.clear();
  await s.act((l) => l.loadMore());
  assert.deepEqual([ids(s), s.now.notice], [['a', 'b'], null]);

  s.fail.add('');
  await s.act(() => { void s.client.invalidateQueries(); });
  assert.deepEqual([ids(s), s.now.notice], [['a', 'b'], { kind: 'refresh', message: '서버 오류' }]);
  // 갱신에 실패한 채 다음 페이지만 받아 오류를 지우지 않는다
  await s.act((l) => l.loadMore());
  assert.deepEqual([ids(s), s.now.notice?.kind], [['a', 'b'], 'refresh']);
  s.fail.clear();
  s.pages[0] = [query('a2')];
  await s.act((l) => l.loadMore());
  assert.deepEqual([ids(s), s.now.notice], [['a2', 'b', 'c'], null]);
});

test('질문 목록: 더 불러오기가 진행 중인 새로 고침을 취소하지 않는다', async (t) => {
  const s = await mountList(t, [[query('a')], [query('b')]]);
  s.pages[0] = [query('a2')];
  await s.act((l) => { void s.client.invalidateQueries(); void l.loadMore(); });
  assert.deepEqual(ids(s), ['a2', 'b']);
});

test('질문 목록: 첫 조회 실패는 빈 목록이 아니다', async (t) => {
  const s = await mountList(t, []);
  s.fail.add('');
  await s.act(() => { void s.client.resetQueries(); });
  assert.deepEqual([s.now.error?.message, s.now.empty, s.now.complete, s.now.notice], ['서버 오류', false, false, null]);
});

test('질문 목록 안내: 실패 종류마다 다른 문구와 재시도를 준다', () => {
  const show = (notice) => text(render(h(QueryListNotice, { notice, onRefresh: noop, onLoadMore: noop })));
  assert.match(show({ kind: 'more', message: 'X' }), /더 불러오지 못했습니다.*X.*이어서 불러오기/);
  assert.match(show({ kind: 'refresh', message: 'X' }), /이전에 불러온 설정과 비용.*X.*목록 새로 고침/);
  assert.equal(show(null), '');
});

test('수집 관리: 추가 실패는 목록 아래, 갱신 실패는 목록 위에 보이고 행은 남는다', () => {
  const q = query('a', { query: '전세 질문', engines: ['chatgpt'], brandAliases: [], competitorAliases: [], frequency: 'weekly', active: true, lastCapturedAt: null, captureReserve: { totalKrw: 1000, byEngine: [] } });
  const show = (kind) => text(render(h(QueryClientProvider, { client: new QueryClient() }, h(QueryManager, {
    queries: [q], loading: false, error: null, notice: kind && { kind, message: 'X' }, defaultMarket: 'ko-KR', engineCosts: null, hasMore: true, loadingMore: false,
    onRetry: noop, onLoadMore: noop, onCreated: noop, onDeleted: noop,
  }))));
  assert.match(show('more'), /전세 질문.*더 불러오지 못했습니다.*이어서 불러오기/);
  assert.match(show('refresh'), /새로 고치지 못해.*목록 새로 고침.*전세 질문.*질문 더 불러오기/);
  assert.doesNotMatch(show(null), /못했습니다|못해/);
});

test('AI 유입 기간: 요약 없이 기간을 골랐으면 일치 여부를 알 수 없다고 적는다', () => {
  const f = (inflowDays, inflowSamePeriod) => ({ inflowDays, inflowSamePeriod });
  assert.deepEqual(T.inflowPeriod(f(7, true), true), { days: 7, match: 'same' });
  assert.deepEqual(T.inflowPeriod(f(30, false), true), { days: 30, match: 'different' });
  assert.deepEqual(T.inflowPeriod(undefined, true), { days: 30, match: 'unknown' });
  assert.deepEqual(T.inflowPeriod(undefined, false), { days: 30, match: 'same' });
  const card = (periodMatch) => text(render(h(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } }) }, h(AiInflowCard, { days: 30, periodMatch, domainId: null, ga4DomainId: null, onGa4DomainChange: noop }))));
  assert.match(card('unknown'), /확인할 수 없습니다/);
  assert.match(card('different'), /가시성 기간과 다름/);
  assert.doesNotMatch(card('same'), /확인할 수 없습니다|기간과 다름/);
});

test('범위: 딥링크는 확인 전 ready=false, 확인 후 도메인·시장을 한 번에 적용한다', async (t) => {
  search = 'domainId=d1';
  global.fetch = async () => reply({ data: [{ id: 'd1', url: 'vestra.ai.kr', market: 'en-US' }] });
  const m = await mountScope(t, [query('a', { market: 'en-US', domainId: 'd1' }), query('b', { market: 'en-US' })]);
  assert.equal(m.seen.history[0].ready, false);
  const asked = new Set(m.seen.history.filter((s) => s.ready).map((s) => JSON.stringify(s.filters)));
  assert.deepEqual([...asked].map((s) => JSON.parse(s)), [{ market: 'en-US', queryId: null, domainId: 'd1', engine: null, range: null }]);
  assert.deepEqual(m.seen.now.scopedQueries.map((q) => q.id), ['a']);
});

test('범위: 없는 도메인은 전체로 조회하고, 목록 조회 실패는 없음으로 처리하지 않는다', async (t) => {
  search = 'domainId=other';
  global.fetch = async () => reply({ data: [] });
  const missing = await mountScope(t, []);
  assert.deepEqual([missing.seen.now.ready, missing.seen.now.domainMissing, missing.seen.now.filters.domainId], [true, true, null]);
  global.fetch = async () => reply({ error: { code: 'internal_error', message: '실패' } }, { ok: false, status: 500 });
  const failed = await mountScope(t, []);
  assert.deepEqual([failed.seen.now.ready, failed.seen.now.domainMissing, failed.seen.now.domainError?.message], [false, false, '실패']);
});

const group = (g, o) => ({ group: g, questionCount: 1, mentionMeasuredQuestions: 0, citationMeasuredQuestions: 0, mentionState: 'unmeasured', mentionRate: null, citationRate: null, ...counts(), ...o });

test('질문 표: 언급 0·과거·대상 아님을 글자로 구분하고 50행씩 보여준다', () => {
  const row = (id, o) => ({ id, query: `질문 ${id}`, group: 'problem', current: true, mentionState: 'mentioned', totals: counts({ attempts: 1, mentionValid: 1, mentioned: 1 }), cells: [], ...o });
  const zero = row('z', { mentionState: 'zero', totals: counts({ attempts: 3, mentionValid: 3 }), cells: [engine('chatgpt', { attempts: 3, mentionValid: 3 })] });
  const past = row('p', { current: false, query: '<img src=x onerror=1>', cells: [{ ...engine('gemini', { attempts: 1, failed: 1 }), configured: false }] });
  const many = Array.from({ length: 60 }, (_, i) => row(`m${i}`));
  const html = render(h(QuestionTable, { groups: [group('brand', { questionCount: 0 }), group('service', { questionCount: 0 }), group('problem', { questionCount: 62 })], engines: [engine('chatgpt'), engine('gemini')], questions: [zero, past, ...many], questionsTruncated: false }));
  const t = text(html);
  assert.equal((html.match(/class="vis-zero"/g) ?? []).length, 1);
  for (const s of ['언급 0', '언급 0/3', '과거 질문', '과거 수집', '수집 실패', '대상 아님', '엔진 합계', '문제 해결 질문 62개', '질문 더 보기(50/62)']) assert.ok(t.includes(s), s);
  assert.ok(!t.includes('브랜드 질문'));
  assert.ok(!html.includes('<img'));
  assert.equal((html.match(/질문 m\d+/g) ?? []).length, 48);
  assert.match(html, /tabindex="0" role="region"/);
});

test('판정: 서버 문장을 그대로 쓰고 평가 제외 묶음을 0으로 적지 않는다', () => {
  const t = text(render(h(VerdictSection, {
    verdict: { code: 'problem_zero', sentence: '판정 문장', notes: [{ code: 'brand_excluded', text: '제외 안내' }] },
    groups: [group('brand', { attempts: 32, brandExcluded: 24, noResult: 8, mentionState: 'excluded', cited: 14, citationValid: 24, citationRate: 14 / 24 }), group('problem', { attempts: 198, mentionValid: 198, citationValid: 198, mentionState: 'zero', mentionRate: 0, citationRate: 0 })],
  })));
  for (const s of ['판정 문장', '제외 안내', '평가 제외', '14/24', '58%', '0/198', '0%', '언급은 추천과 다릅니다']) assert.ok(t.includes(s), s);
});

test('출처·할 일: 10개로 접고 순위 밖 자사도 밝히며, 주제는 URL 인코딩한다', () => {
  const hosts = Array.from({ length: 50 }, (_, i) => ({ rank: i + 1, host: `h${i + 1}.com`, count: 100 - i, ownCount: 0 }));
  const html = render(h(SourceRanking, { sources: { hosts, own: [{ rank: 77, host: 'vestra.ai.kr', count: 2, ownCount: 2 }], hostCount: 234, itemCount: 1631, excludedItems: 3 } }));
  assert.equal((html.match(/<th scope="row"/g) ?? []).length, 10);
  for (const s of ['vestra.ai.kr 77위(2건)', '출처 234개 · 인용 1,631건', '상위 50개 보기', '잘못된 3건']) assert.ok(text(html).includes(s), s);

  const action = (code) => render(h(NextAction, { action: { code, sentence: '문장', question: { id: 'q', query: '전세&사기?#1' }, host: null } }));
  assert.match(action('write_blog'), /topic=%EC%A0%84%EC%84%B8%26%EC%82%AC%EA%B8%B0%3F%231"/);
  assert.ok(!action('check_source').includes('href'));
});
