/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, global, setTimeout, URL */
// SEO 진단 재설계 화면 규칙(설계 규칙 §5.2~5.5): 상태별 문구 · 선택 상태 · 커서 거절 · 세션 만료 · 유료 요청의 멱등키.
require('../../../../lib/visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
require.extensions['.tsx'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }, fileName: file,
}).outputText, file);

// jsdom 없이 훅만 마운트한다(consulting/__tests__/review-fixes.test.cjs 와 같은 방식)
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
const T = require('../seo-text.ts');
const C = require('../constants.ts');
const api = require('../api.ts');
const { useSeoSelection, pickDomain } = require('../hooks/use-seo-selection.ts');
const { useKeywords } = require('../hooks/use-seo-keywords.ts');
const { useKeywordActions } = require('../hooks/use-keyword-actions.ts');
const { useKeywordLists } = require('../hooks/use-keyword-lists.ts');
const { useRunSection } = require('../hooks/use-run-section.ts');
const { SeoSummary } = require('../components/summary/SeoSummary.tsx');
const { TechnicalChecklist } = require('../components/TechnicalChecklist.tsx');
const { TechnicalSection } = require('../components/TechnicalSection.tsx');
const { KeywordRankingTable } = require('../components/KeywordRankingTable.tsx');
const { CollapsibleSection } = require('../../components/CollapsibleSection.tsx');

const h = React.createElement;
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity }, mutations: { gcTime: Infinity } } });
const render = (el, client = newClient()) => { const html = renderToStaticMarkup(h(QueryClientProvider, { client }, el)); client.clear(); return html; };
const reply = (data, extra = {}) => ({ ok: true, redirected: false, status: 200, json: async () => ({ data }), ...extra });
const failure = (status, code, message) => ({ ok: false, redirected: false, status, json: async () => ({ error: { code, message } }) });

async function mount(t, useProbe) {
  const client = newClient();
  const root = createRoot(container());
  const seen = {};
  const Probe = () => { seen.now = useProbe(); return null; };
  const settle = () => React.act(async () => { await new Promise((ok) => setTimeout(ok, 20)); });
  t.after(async () => { await React.act(async () => root.unmount()); client.clear(); });
  await React.act(async () => root.render(h(QueryClientProvider, { client }, h(Probe))));
  await settle();
  const act = async (fn) => { await React.act(async () => { await fn(seen.now); }); await settle(); };
  return { seen, act, client };
}

const summary = (o) => ({ inside: 0, outside: 0, unverified: 0, inconclusive: 0, labsOnly: 0, unmeasured: 0, observedFrom: null, observedTo: null, checkedRange: null, ...o });
const rank = (o) => ({ id: 'r', keywordId: 'k', keyword: '전세사기', market: 'ko-KR', engine: 'google', device: 'desktop', rank: null, rankAbsolute: null, matchedUrl: null, status: 'not_found_in_range', source: 'serp', sourceObservedAt: null, returnedRange: 8, requestedPages: 1, verdict: 'outside', capturedAt: '2026-12-04T16:00:00Z', ...o });

test('순위 칸: 판정마다 문구가 다르고 요청 깊이 100은 어디에도 없다', () => {
  const cases = [
    [{ verdict: 'inside', status: 'ranked', rank: 3 }, '3위 · 1페이지'],
    [{}, '1페이지 밖(상위 8위까지 확인)'],
    [{ verdict: 'unverified', status: 'ranked', rank: 8 }, '8위 · 1페이지 여부 미확인'],
    [{ verdict: 'unverified', returnedRange: 20 }, '확인한 상위 20위 안에서 발견되지 않음'],
    [{ verdict: 'unverified', returnedRange: null }, '확인한 범위에서 발견되지 않음 · 범위 미확인'],
    [{ verdict: 'unverified', returnedRange: 0 }, '확인한 범위에서 발견되지 않음 · 범위 미확인'],
    [{ verdict: 'labs', source: 'labs', status: 'ranked', rank: 12 }, '12위(Labs 기준)'],
    [{ verdict: 'labs', source: 'labs' }, '확인한 범위에서 발견되지 않음'],
    [{ verdict: 'inconclusive', status: 'no_result' }, '결과 없음'],
    [{ verdict: 'inconclusive', status: 'ranked', rank: null }, '순위 확인'],
  ];
  for (const [o, expected] of cases) assert.equal(T.rankCellText(rank(o)), expected);
});

test('관측일: 직접 검색은 수집, Labs는 기준 시각. 모두 한국 날짜', () => {
  assert.equal(T.observedCellText(rank({})), '수집 2026-12-05'); // UTC 16시 = 다음 날 KST
  assert.equal(T.observedCellText(rank({ source: 'labs', sourceObservedAt: '2026-11-01T00:00:00Z' })), 'Labs 기준 2026-11-01');
  assert.equal(T.observedCellText(rank({ source: 'labs' })), '기준일 미확인 · 수집 2026-12-05');
});

test('신선도·재진단·점검 범위: 상태마다 다른 글자', () => {
  const label = (state, ageDays = null) => T.freshnessText({ state, ageDays }).label;
  assert.equal(label('fresh', 14), '최신(14일 전)');
  assert.equal(label('stale', 25), '오래됨(25일 전)');
  assert.equal(label('never_collected'), '완료한 전체 진단 없음');
  assert.equal(label('future'), '시각 확인 필요');
  assert.equal(label('error'), '확인 실패');
  assert.match(T.newerAttemptText({ status: 'partial', at: '2026-12-04T05:09:04Z' }), /2026-12-04 진단은 부분 완료/);
  assert.match(T.newerAttemptText({ status: 'pending', at: '2026-12-04T05:09:04Z' }), /진행 중/);
  assert.deepEqual([null, 7, 14, 30].map(T.reauditText), ['정기 재진단 꺼짐', '정기 재진단 매주', '정기 재진단 2주마다', '정기 재진단 매달']);
  assert.deepEqual([1, 20, null].map(T.crawlScopeText), ['부분 점검(대표 페이지 1개)', '20페이지 점검', '점검 범위 미확인']);
});

test('순위 요약: 확인 기록이 없으면 0·0이 아니고, 0인 나머지는 숨긴다', () => {
  assert.equal(T.rankHeadline(summary({ unmeasured: 94 })), '1페이지 확인 기록 없음');
  assert.equal(T.rankHeadline(summary({ outside: 10 })), '1페이지 안 0 · 밖 10');
  assert.deepEqual(T.rankExtras(summary({ unmeasured: 94 })), ['측정 기록 없음(수집 실패 포함 가능) 94개 키워드']);
  assert.equal(T.rankExtras(summary({ unverified: 1, inconclusive: 1, labsOnly: 1, unmeasured: 1 })).length, 4);
  assert.equal(T.checkedRangeText({ min: 7, max: 9 }), '밖은 상위 7~9위까지 확인');
});

test('확인 비율은 내림해 90% 경계를 넘어 보이지 않는다', () => {
  assert.equal(C.coverageText(0.8977), '89%');
  assert.equal(C.coverageText(null), '—');
  assert.doesNotMatch(C.insufficientText(0.5), /판정률/);
});

const overview = (o = {}) => ({
  domainId: 'A', market: 'ko-KR', checkedAt: '2026-12-28T06:00:00Z',
  freshness: { source: 'seo', state: 'stale', observedAt: '2026-12-02T07:58:35Z', ageDays: 25, newerAttempt: null },
  technical: { state: 'ok', data: { auditId: 't', scope: 'technical', mode: 'instant', completedAt: '2026-12-16T05:53:36Z', crawledPages: 1, requestedPages: 1, score: { kind: 'score', score: 99, coverage: 1, version: 'v2' }, counts: { fail: 0, warning: 1, unknown: 0, pass: 14, not_applicable: 0 } } },
  topic: { state: 'ok', data: {
    basis: { auditId: 'b', status: 'partial', createdAt: '2026-12-04T04:39:41Z', completedAt: null, seedKeywords: [] }, newerAttempt: null,
    current: { total: 104, opportunities: 10 }, previous: { total: 175, opportunities: 15 }, rankings: { state: 'ok', data: summary({ outside: 10, unmeasured: 94 }) },
  } }, ...o,
});
const sources = (search) => ({
  period: { days: 30, current: { from: '2026-11-28', to: '2026-12-27' }, previous: { from: '2026-10-29', to: '2026-11-27' }, time_zone: 'Asia/Seoul' },
  sources: search ? { state: 'ok', collected_at: '2026-12-28T00:00:00Z', host: 'a.test', property_id: '1', data: { rows: [{ channel: 'search', label: '검색', session_share: 0, ...search }], totals: { sessions: 0, sign_up: 0 }, unallocated: { sessions: 0, sign_up: 0 }, partial: true, before_utm: false } } : { state: 'not_configured' },
});
function summaryText({ data, error = null, canWrite = true, search, reaudit }) {
  const client = newClient();
  const { ga4QueryKeys } = require('../../../../hooks/ga4QueryKeys.ts');
  client.setQueryData(ga4QueryKeys.marketingSources(30, 'A'), sources(search));
  if (reaudit) client.setQueryData(['seo', 'reaudit'], reaudit);
  return text(render(h(SeoSummary, { domainId: 'A', query: { data, error, isFetching: false, refetch: noop }, canWrite, onOpenSettings: noop }), client));
}

test('요약: 점검 범위가 점수보다 먼저이고 서버가 센 전체 개수를 보인다', () => {
  const html = summaryText({ data: overview(), search: { sessions: 36, sign_up: 2 }, reaudit: { days: null } });
  assert.ok(html.indexOf('부분 점검(대표 페이지 1개)') < html.indexOf('점수 99점'));
  for (const s of ['오래됨(25일 전)', '정기 재진단 꺼짐', '설정으로 이동', '방문 36세션 · 가입 2건', '서로 다른 지표', '부분 집계입니다', '기회 10개', '현재 주제 104개', '1페이지 안 0 · 밖 10']) assert.ok(html.includes(s), s);
  assert.doesNotMatch(html, /전환율|100위/);
});

test('요약: 블록 실패·기록 없음·주제 없음을 0으로 쓰지 않고 다른 항목은 그대로 보인다', () => {
  const none = overview({ technical: { state: 'none' }, topic: { state: 'ok', data: { basis: null, newerAttempt: null, current: null, previous: { total: 3, opportunities: 0 }, rankings: { state: 'none' } } } });
  const a = summaryText({ data: none, search: { sessions: 0, sign_up: 0 } });
  assert.match(a, /기술 상태 수집 기록 없음/);
  assert.equal(a.split('현재 주제를 알 수 없음').length - 1, 2);
  assert.match(a, /방문 0세션 · 가입 0건/); // 실제 0은 0으로
  const b = summaryText({ data: overview({ topic: { state: 'error' } }) });
  assert.match(b, /키워드 기회 불러오지 못했습니다/);
  assert.match(b, /순위 현황 불러오지 못했습니다/);
  assert.match(b, /점수 99점/);
  assert.match(b, /GA4 연결 필요/);
  assert.doesNotMatch(b, /방문 0세션/);
  const c = summaryText({ data: undefined, error: new Error('장애') });
  assert.equal(c.split('불러오지 못했습니다').length - 1, 4);
  assert.doesNotMatch(c, /0개|0세션/);
});

test('요약: 무료 플랜은 설정 이동 대신 플랜을 안내하고, 판정 부족이면 점수가 없다', () => {
  const data = overview();
  data.technical.data.score = { kind: 'insufficient', coverage: 0.5, version: 'v2' };
  const html = summaryText({ data, canWrite: false });
  assert.match(html, /Starter 플랜부터 설정 가능/);
  assert.doesNotMatch(html, /설정으로 이동|점수 \d/);
  assert.match(html, /판정 부족/);
});

const check = (key, status, o = {}) => ({ key, label: `항목-${key}`, status, weight: 7, detail: `근거-${key}`, evaluatedSamples: 1, failedSamples: 0, affectedUrls: [], recommendation: null, ...o });
test('기술 문제: 실패→주의→미확인은 펼치고 통과·해당 없음은 접는다. 위험한 URL은 링크가 아니다', () => {
  const html = render(h(TechnicalChecklist, { crawledPages: 1, checks: [check('p', 'pass'), check('u', 'unknown'), check('n', 'not_applicable'), check('w', 'warning', { recommendation: '<img src=x>' }), check('f', 'fail')] }));
  const t = text(html);
  assert.ok(t.indexOf('항목-f') < t.indexOf('항목-w') && t.indexOf('항목-w') < t.indexOf('항목-u'));
  assert.doesNotMatch(t, /항목-p|항목-n|가중치|표본/);
  assert.match(t, /통과 1개/);
  assert.match(t, /해당 없음 1개/);
  assert.match(html, /aria-expanded="false" aria-controls=/);
  assert.doesNotMatch(html, /<img/);
  assert.match(text(render(h(TechnicalChecklist, { crawledPages: 1, checks: [check('u', 'unknown')] }))), /문제 없음 부분 점검\(대표 페이지 1개\) · 미확인 1개/);
  const { AffectedUrls } = require('../components/CheckRow.tsx');
  const urls = render(h(AffectedUrls, { urls: ['javascript:alert(1)', 'https://a.test/x'] }));
  assert.equal(urls.split('<a ').length - 1, 1);
  assert.match(urls, /href="https:\/\/a\.test\/x"[^>]*rel="noopener noreferrer nofollow"/);
});

test('기술 문제: 고른 진단에 기술 결과가 없으면 최신 결과로 대신하지 않는다', () => {
  const client = newClient();
  const base = { domainId: 'A', scope: 'research', status: 'failed', createdAt: '2026-12-02T00:00:00Z', completedAt: null, crawledPages: null, checks: [check('u', 'unknown')], technicalScore: null, coverage: 0 };
  client.setQueryData(['seo', 'audit-detail', 'A', 'old'], { id: 'old', ...base });
  const html = text(render(h(TechnicalSection, { domainId: 'A', historyAuditId: 'old', onBackToLatest: noop, overview: { data: overview(), error: null, isFetching: false, refetch: noop } }), client));
  assert.match(html, /이력에서 선택한 진단\(2026-12-02 · 키워드 리서치\)/);
  assert.match(html, /이 진단에는 기술 결과가 없습니다/);
  assert.doesNotMatch(html, /항목-u/);
});

test('목록: 재조회에 실패해도 불러온 행을 지우지 않는다', () => {
  const list = { items: [rank({})], loading: false, error: null, failure: '장애', busy: false, hasMore: true, fetchingMore: false, loadMore: noop, retry: noop };
  const html = render(h(KeywordRankingTable, { caption: '순위', list, empty: '없음' }));
  assert.match(text(html), /전세사기.*장애.*다시 시도/);
  assert.match(html, /<caption/);
});

test('접기: open 을 주면 부모 값이 우선, 없으면 autoOpen 그대로', () => {
  const at = (p) => /aria-expanded="true"/.test(render(h(CollapsibleSection, { id: 'x', title: 't', children: 'c', ...p })));
  assert.deepEqual([at({ autoOpen: true }), at({ autoOpen: false }), at({ open: false, autoOpen: true }), at({ open: true })], [true, false, false, true]);
});

const DOMAINS = [{ id: 'A' }, { id: 'B' }];
test('도메인: 딥링크 > 마지막 선택 > 첫 도메인. 소유하지 않은 값은 무시', () => {
  assert.equal(pickDomain(DOMAINS, 'B', 'A'), 'B');
  assert.equal(pickDomain(DOMAINS, 'X', 'B'), 'B');
  assert.equal(pickDomain(DOMAINS, 'X', 'Y'), 'A');
  assert.equal(pickDomain([], 'A', null), null);
});

test('선택: 이력 선택·재개·새 실행·도메인 전환·늦은 응답', async (t) => {
  global.fetch = async (url) => {
    const d = new URL(url, 'https://app.test').searchParams.get('domainId');
    return reply({ items: [{ id: `${d}-new`, domainId: d }, { id: `${d}-old`, domainId: d }], nextCursor: null });
  };
  const m = await mount(t, () => useSeoSelection(DOMAINS, 'A'));
  const at = () => [m.seen.now.domainId, m.seen.now.activeAuditId, m.seen.now.historyAuditId];
  assert.deepEqual(at(), ['A', 'A-new', null]);
  await m.act((s) => s.selectHistory('A-old'));
  assert.deepEqual(at(), ['A', 'A-old', 'A-old']);
  await m.act((s) => s.applyAudit({ id: 'A-old', domainId: 'A' })); // 고른 진단을 재개
  assert.deepEqual(at(), ['A', 'A-old', 'A-old']);
  await m.act((s) => s.applyAudit({ id: 'A-run', domainId: 'A' })); // 새 실행
  assert.deepEqual(at(), ['A', 'A-run', null]);
  await m.act((s) => { s.selectHistory('A-old'); s.selectDomain('B'); });
  assert.deepEqual(at(), ['B', 'B-new', null]);
  await m.act((s) => s.applyAudit({ id: 'A-late', domainId: 'A' }));
  assert.deepEqual(at(), ['B', 'B-new', null]);
});

test('더 보기: 기준이 바뀌어 커서가 거절되면 첫 페이지부터 다시 읽는다', async (t) => {
  const calls = [];
  let basis = 'old';
  global.fetch = async (url) => {
    const q = new URL(url, 'https://app.test').searchParams;
    calls.push(q.get('cursor'));
    assert.equal(q.get('set'), 'current');
    if (q.get('cursor') && q.get('cursor') !== basis) return failure(400, 'bad_request', '커서 불일치');
    return reply({ items: [{ id: `${basis}-1` }], nextCursor: basis, basis: null, counts: null });
  };
  const m = await mount(t, () => useKeywords('A', 'current'));
  basis = 'new';
  await m.act((l) => l.loadMore());
  assert.deepEqual(m.seen.now.items.map((i) => i.id), ['new-1']);
  assert.equal(m.seen.now.failure, null);
  assert.deepEqual(calls, [null, 'old', null]);
});

test('세션 만료: 로그인 화면으로 돌아온 200 HTML을 빈 결과로 읽지 않는다', async () => {
  const expired = (e) => e instanceof api.SeoApiError && e.status === 401 && /다시 로그인/.test(e.message);
  global.fetch = async () => reply(undefined, { redirected: true });
  await assert.rejects(api.getOverview('A'), expired);
  global.fetch = async () => reply(undefined, { json: async () => { throw new SyntaxError('html'); } });
  await assert.rejects(api.getOverview('A'), expired);
  global.fetch = async () => failure(500, 'internal_error', '처리 실패');
  await assert.rejects(api.getOverview('A'), /처리 실패/);
});

test('순위 갱신: 실패한 같은 입력은 같은 키, 확인된 실행 뒤엔 새 키. 불러온 행만 보내고 10조합을 넘기지 않는다', async (t) => {
  const bodies = [];
  let fail = true;
  global.fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return fail ? failure(500, 'internal_error', '유실') : reply({ id: 'run', domainId: 'A' });
  };
  const rows = Array.from({ length: 11 }, (_, i) => ({ id: `k${i}`, engine: 'google' }));
  const m = await mount(t, () => useKeywordActions({ domainId: 'A', rows, canWrite: true, onAudit: noop }));
  await m.act((a) => { a.toggle('k0'); a.toggle('ghost'); });
  await m.act((a) => a.refresh());
  fail = false;
  await m.act((a) => a.refresh());
  assert.deepEqual(bodies.map((b) => b.keywordIds), [['k0'], ['k0']]);
  assert.equal(bodies[0].runKey, bodies[1].runKey);
  await m.act((a) => a.toggle('k0'));
  await m.act((a) => a.refresh());
  assert.notEqual(bodies[2].runKey, bodies[0].runKey);
  await m.act((a) => rows.forEach((r) => a.toggle(r.id)));
  assert.equal(m.seen.now.overLimit, true);
  await m.act((a) => a.refresh());
  assert.equal(bodies.length, 3);
});

const basis = (id) => id && { auditId: id, status: 'completed', createdAt: '2026-12-04T00:00:00Z', completedAt: null, seedKeywords: [] };
/** 목록별 기준·행을 따로 바꿔 응답 도착 순서를 만든다 */
function listServer(state) {
  const calls = { current: 0, previous: 0, latest: 0, posts: [] };
  global.fetch = async (url, init) => {
    if (init?.method === 'POST') { calls.posts.push(JSON.parse(init.body)); return reply({ id: 'run', domainId: 'A' }); }
    const q = new URL(url, 'https://app.test').searchParams;
    const name = q.get('set') ?? q.get('view');
    calls[name] += 1;
    const s = state[name];
    if (s.fail) return failure(500, 'internal_error', '장애');
    return reply({ items: (s.ids ?? []).map((id) => ({ id, engine: 'google' })), nextCursor: null, basis: basis(s.basis), counts: null });
  };
  return calls;
}
const useSection = () => {
  const [previousOpen, setPreviousOpen] = React.useState(true);
  const lists = useKeywordLists({ domainId: 'A', previousOpen, historyOpen: false });
  const actions = useKeywordActions({ domainId: 'A', rows: lists.rows, basisId: lists.basisId, canWrite: true, onAudit: noop });
  return { lists, actions, setPreviousOpen };
};
const refetchList = (m, set) => m.client.refetchQueries({ predicate: (q) => q.queryKey[2]?.set === set });

for (const first of ['current', 'previous']) {
  test(`기준 변경: ${first} 응답이 먼저 와도 중복 없이 세고 나머지 목록도 새 기준으로 맞춘다`, async (t) => {
    const state = { current: { basis: 'old', ids: ['x', 'y'] }, previous: { basis: 'old', ids: ['z'] }, latest: { basis: 'old' } };
    listServer(state);
    const m = await mount(t, useSection);
    await m.act((s) => { s.actions.toggle('x'); s.actions.toggle('z'); });
    assert.equal(m.seen.now.actions.comboCount, 2);
    Object.assign(state, { current: { basis: 'new', ids: ['z'] }, previous: { basis: 'new', ids: ['x', 'y'] }, latest: { basis: 'new' } });
    await m.act(() => refetchList(m, first));
    await m.act(noop);
    assert.deepEqual(m.seen.now.lists.rows.map((r) => r.id), ['z', 'x', 'y']);
    assert.equal(m.seen.now.actions.selectedCount, 0);
    assert.match(m.seen.now.actions.message.text, /선택을 비웠습니다/);
  });
}

test('기준 변경: 맞추는 조회가 실패하면 되풀이하지 않고, 겹친 행은 한 번만 보낸다', async (t) => {
  const state = { current: { basis: 'old', ids: ['x'] }, previous: { basis: 'old', ids: ['z'] }, latest: { basis: 'old' } };
  const calls = listServer(state);
  const m = await mount(t, useSection);
  state.current = { basis: 'new', ids: ['z'] };
  state.previous.fail = true;
  await m.act(() => refetchList(m, 'current'));
  // useKeywords 는 실패를 1초 뒤 한 번 더 시도한다
  await React.act(async () => { await new Promise((ok) => setTimeout(ok, 1300)); });
  const settled = { ...calls };
  await m.act(noop); await m.act(noop);
  assert.deepEqual([calls.current, calls.previous, calls.latest], [settled.current, settled.previous, settled.latest]);
  assert.ok(calls.previous <= 3 && calls.current <= 3, JSON.stringify(calls));
  assert.deepEqual(m.seen.now.lists.rows.map((r) => r.id), ['z', 'z']); // 두 표에 겹쳐 남은 상태
  await m.act((s) => s.actions.toggle('z'));
  assert.deepEqual([m.seen.now.actions.selectedCount, m.seen.now.actions.comboCount], [1, 1]);
  await m.act((s) => s.actions.refresh());
  assert.deepEqual(calls.posts[0].keywordIds, ['z']);
});

test('기준 변경: 닫힌 이전 목록은 조회하지 않고 다시 열 때 맞춘다. 기준이 같으면 선택을 유지한다', async (t) => {
  const state = { current: { basis: null, ids: [] }, previous: { basis: null, ids: ['x'] }, latest: { basis: null } };
  const calls = listServer(state);
  const m = await mount(t, useSection);
  await m.act((s) => s.actions.toggle('x'));
  await m.act(() => refetchList(m, 'current'));
  assert.equal(m.seen.now.actions.selectedCount, 1);
  assert.deepEqual([calls.current, calls.previous, calls.latest], [2, 1, 1]);
  await m.act((s) => s.setPreviousOpen(false));
  Object.assign(state, { current: { basis: 'new', ids: ['x'] }, previous: { basis: 'new', ids: [] }, latest: { basis: 'new' } });
  await m.act(() => refetchList(m, 'current'));
  assert.equal(calls.previous, 1);
  assert.equal(m.seen.now.actions.selectedCount, 0); // 기준 없음 → 있음도 변경이다
  await m.act((s) => s.setPreviousOpen(true));
  assert.deepEqual(m.seen.now.lists.rows.map((r) => r.id), ['x']);
});

test('실행 접기: 직접 닫은 선택은 그 도메인에 머무는 동안만 유지된다(A→B→A 초기화)', async (t) => {
  let move;
  const m = await mount(t, () => { const [d, set] = React.useState('A'); move = set; return useRunSection(d); });
  await m.act((r) => r.setOpen(false));
  assert.equal(m.seen.now.choice, false);
  await m.act(() => move('B'));
  assert.equal(m.seen.now.choice, null);
  await m.act(() => move('A'));
  assert.equal(m.seen.now.choice, null); // null 이면 화면이 자동 열림 조건을 따른다
  await m.act((r) => r.setOpen(true));
  assert.equal(m.seen.now.choice, true);
});
