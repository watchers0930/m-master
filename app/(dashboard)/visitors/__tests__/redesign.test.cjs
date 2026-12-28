/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, global, URL */
// 방문자 분석 재설계 화면 규칙(설계 §5·§6.2): 문구 · API 래퍼 · 상태별 표시 · 설정 전환 · 그래프 키보드 조작.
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
const { QueryClient, QueryClientProvider, QueryObserver } = require('@tanstack/react-query');
const T = require('../visitors-text.ts');
const api = require('../../../../hooks/visitorsApi.ts');
const { ga4QueryKeys } = require('../../../../hooks/ga4QueryKeys.ts');
const { kstToday, msToNextKstDay, subscribeKstDay } = require('../../../../hooks/useKstToday.ts');
const { dateLagInterval } = require('../../../../hooks/useVisitorsData.ts');
const { DailyLinePlot } = require('../../../../components/charts/DailyLinePlot.tsx');
const VisitorsPage = require('../page.tsx').default;

const h = React.createElement;
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const cmp = (current, previous, change) => ({ current, previous, change });
const ok = (data) => ({ state: 'ok', data, collected_at: '2026-12-28T03:00:00Z', host: 'vestra.ai.kr', property_id: 'properties/1', scope_level: 'host' });
const failed = { state: 'error', code: 'quota_exceeded', retryable: true };

function sample(patch = {}) {
  const bySource = ['accounts.google.com', 'nid.naver.com'].map((source, i) => ({
    source, medium: 'referral', sessions: 40 - i, daily: [{ date: '2026-12-27', sessions: 3 }, { date: '2026-12-28', sessions: null }], landings: [{ path: null, sessions: 14 }],
  }));
  return {
    scope: { period: '30d', days: 30, timeZone: 'Asia/Seoul', current: { from: '2026-11-29', to: '2026-12-28' }, previous: { from: '2026-10-30', to: '2026-11-28' }, excludeInternal: true, internalPrefixes: ['/admin', '/agent'] },
    summary: ok({
      sessions: cmp(217, 205, 0.0585), engagementRate: cmp(0.6037, 0.6195, -0.0158), averageSessionSeconds: cmp(407.9, 684.3, -0.4038),
      reach: { state: 'ok', reached: cmp(34, 46, -0.2609), rate: cmp(0.1567, 0.2244, -0.0677), loginReturn: 25, signupScreen: 7 },
      comparison: 'ok', firstMeasuredOn: '2026-08-31', internalTouched: 19,
    }),
    landings: ok({ totalSessions: 217, otherSessions: 2, reachState: 'ok', rows: [{ path: '/', sessions: 80, reached: 14, reachRate: 0.175 }, { path: null, sessions: 25, reached: null, reachRate: null }] }),
    daily: ok({ points: [{ date: '2026-12-27', sessions: 5, views: 11 }, { date: '2026-12-28', sessions: null, views: null }] }),
    pages: ok({ totalViews: 900, otherViews: 100, pathCount: 41, rows: [{ path: '/<img src=x onerror=1>', title: '<script>x</script>', titleCount: 3, views: 800, sessions: 90 }] }),
    devices: ok({ totalSessions: 217, devices: [{ label: 'desktop', sessions: 150, share: 0.691 }], browsers: [{ label: 'Chrome', sessions: 217, share: 1 }], otherDevices: 67, otherBrowsers: 0 }),
    inflow: ok({ totalSessions: 217, baseSessions: 138, otherSessions: 0, partial: false, rows: [{ source: '(direct)', medium: '(none)', sessions: 73, share: 0.529 }], loginReturn: { sessions: 79, shareOfTotal: 0.364, bySource } }),
    ...patch,
  };
}

/** 기본 범위(30d·기본 도메인·제외 켬)의 캐시를 채우고 페이지 전체를 그린다 */
function page(data, key = ga4QueryKeys.visitors('30d', null, true, kstToday())) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  if (data) client.setQueryData(key, data);
  return renderToStaticMarkup(h(QueryClientProvider, { client }, h(VisitorsPage)));
}

test('시간: 반올림해도 60초가 남지 않고 null은 0초가 아니다', () => {
  assert.deepEqual([null, 0, 59.6, 119.7, 407.9].map(T.durationText), ['—', '0초', '1분 0초', '2분 0초', '6분 48초']);
});

test('증감: 비율은 %p, 계산할 수 없으면 이유를 적는다', () => {
  assert.equal(T.changeText(cmp(217, 205, 0.0585), 'relative', 'ok'), '직전 대비 +5.9%');
  assert.equal(T.changeText(cmp(0.6037, 0.6195, -0.0158), 'point', 'ok'), '직전 대비 -1.6%p');
  assert.equal(T.changeText(cmp(1, 1, -0.0001), 'relative', 'ok'), '직전 대비 0.0%');
  assert.equal(T.changeText(cmp(5, 0, null), 'relative', 'ok'), '계산 불가 · 직전 0');
  assert.equal(T.changeText(cmp(0.5, null, null), 'point', 'ok'), '계산 불가 · 직전 값 없음');
  assert.equal(T.changeText(cmp(null, 0.5, null), 'point', 'ok'), '계산 불가 · 이번 기간 값 없음');
  assert.equal(T.changeText(cmp(5, 3, null), 'relative', 'unknown'), '직전 기간과 비교 불가');
  assert.match(T.comparisonNote({ comparison: 'before_measurement', firstMeasuredOn: '2026-08-31' }), /첫 측정일 2026-08-31/);
});

const reply = (body, extra = {}) => ({ ok: true, redirected: false, status: 200, json: async () => body, ...extra });

test('API: 쿼리는 스펙대로, 이동·HTML·data 없음은 로그인 만료', async () => {
  const urls = [];
  global.fetch = async (url) => { urls.push(new URL(url, 'http://x')); return reply({ data: {}, error: null }); };
  await api.fetchVisitorsData('7d', null, true);
  await api.fetchVisitorsData('30d', 'd&1', false);
  await api.fetchRealtime(null);
  await api.fetchRealtime('d1');
  assert.deepEqual(urls.map((u) => [u.pathname, Object.fromEntries(u.searchParams)]), [
    ['/api/visitors/data', { period: '7d', exclude_internal: 'true' }],
    ['/api/visitors/data', { period: '30d', exclude_internal: 'false', domain_id: 'd&1' }],
    ['/api/visitors/realtime', {}],
    ['/api/visitors/realtime', { domain_id: 'd1' }],
  ]);
  for (const res of [reply({}, { redirected: true }), reply(null, { json: async () => { throw new SyntaxError('html'); } }), reply({}), reply({ data: null })]) {
    global.fetch = async () => res;
    await assert.rejects(api.fetchVisitorsData('7d', null, true), (e) => e.status === 401 && e.message === '로그인이 만료되었습니다. 다시 로그인하세요.');
  }
  global.fetch = async () => reply({ error: { code: 'not_found', message: '없음' } }, { ok: false, status: 404 });
  await assert.rejects(api.fetchVisitorsData('7d', 'x', true), (e) => e.status === 404 && e.message === '없음');
});

test('정상: 요약·도달·유입이 분자와 분모를 함께 보여준다', () => {
  const t = text(page(sample()));
  for (const s of ['GA4 · vestra.ai.kr · 2026-11-29 ~ 2026-12-28(30일, 한국 시간) · 직전 2026-10-30 ~ 2026-11-28', '남은 세션 중 19개는', '217세션 중 34세션', '15.7%', '직전 대비 -6.8%p',
    '이 중 로그인 복귀 출처 25 · 회원가입 화면 7', '17.5% (14/80)', '첫 페이지 기록 없음', '측정 불가', '표시하지 않은 세션 2', '제목 3개 중', '기타 67세션', '로그인 복귀를 뺀 138세션 기준', '로그인 복귀 79세션', '(전체의 36.4%)', '사이트 내 검색어']) {
    assert.ok(t.includes(s), s);
  }
  assert.doesNotMatch(t, /개선|효과/);
});

test('외부 문자열은 글자로만 그리고 링크로 만들지 않는다', () => {
  const html = page(sample());
  assert.doesNotMatch(html, /<script>x|<img src=x/);
  assert.deepEqual(html.match(/href="[^"]*"/g), ['href="/analytics"']);
});

test('배치 하나가 실패하면 그 카드만 오류이고 0으로 바뀌지 않는다', () => {
  const html = page(sample({ summary: failed, landings: failed }));
  const t = text(html);
  assert.equal((html.match(/GA4 연결 오류/g) ?? []).length, 2);
  assert.equal((html.match(/>다시 시도</g) ?? []).length, 2);
  assert.ok(t.includes('GA4 · vestra.ai.kr ·'), '호스트는 성공한 블록에서');
  assert.ok(!t.includes('도중에 내부 화면'));
  assert.ok(t.includes('로그인 복귀 79세션'));
});

test('연결 범위 없음은 한 번만 안내하고, domain_required면 도메인 선택을 함께 보여준다', () => {
  for (const [state, selects] of [['unmapped', 1], ['domain_required', 2]]) {
    const b = { state };
    const html = page(sample({ summary: b, landings: b, daily: b, pages: b, devices: b, inflow: b }));
    assert.equal((html.match(/role="status"/g) ?? []).length, 1, state);
    assert.equal((html.match(/<select/g) ?? []).length, selects, state);
    assert.doesNotMatch(html, /사이트 행동 요약/);
  }
});

test('도달을 잴 수 없거나 비교할 수 없으면 0 대신 이유', () => {
  const none = cmp(null, null, null);
  const base = sample();
  for (const [state, reason] of [['not_defined', '가입 페이지가 등록되지 않아'], ['inconsistent', 'GA4 집계가 맞지 않거나'], ['truncated', 'GA4 집계가 맞지 않거나']]) {
    const summary = ok({ ...base.summary.data, comparison: 'before_measurement', reach: { state, reached: none, rate: none, loginReturn: null, signupScreen: null } });
    const t = text(page(sample({ summary, landings: ok({ totalSessions: 5, otherSessions: 0, reachState: state, rows: [{ path: '/', sessions: 5, reached: null, reachRate: null }] }) })));
    assert.equal(t.split(reason).length - 1, 2, state);
    assert.ok(t.includes('첫 측정일 2026-08-31') && !t.includes('직전 대비'));
  }
});

test('설정이 다르면 키도 다르고, 새 설정에서는 이전 값 대신 불러오는 중만 보인다', () => {
  const keys = [['30d', null, true, 'D1'], ['30d', null, false, 'D1'], ['7d', null, true, 'D1'], ['30d', 'd1', true, 'D1'], ['30d', null, true, 'D2']].map((a) => JSON.stringify(ga4QueryKeys.visitors(...a)));
  assert.equal(new Set(keys).size, 5);
  const html = page(sample(), ga4QueryKeys.visitors('30d', null, false, kstToday()));
  assert.match(html, /불러오는 중/);
  assert.doesNotMatch(html, /217/);
});

test('재조회가 실패하면 오류만 보이고 이전 값은 숨긴다', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  const queryKey = ga4QueryKeys.visitors('30d', null, true, kstToday());
  client.setQueryData(queryKey, sample());
  await new QueryObserver(client, { queryKey, retry: false, queryFn: async () => { throw new Error('시간 초과'); } }).refetch();
  const html = renderToStaticMarkup(h(QueryClientProvider, { client }, h(VisitorsPage)));
  assert.match(html, /불러올 수 없습니다: 시간 초과/);
  assert.doesNotMatch(html, /217/);
});

test('그래프: null에서 끊고, 하루는 점 하나, 화살표는 양 끝에서 멈춘다', () => {
  const points = [1, null, 3, 4].map((value, i) => ({ date: `2026-12-0${i + 1}`, value }));
  const moves = [];
  const props = { points, label: '세션', onActive: (i) => moves.push(i), describe: String };
  const html = renderToStaticMarkup(h(DailyLinePlot, { ...props, active: null }));
  assert.equal((html.match(/<path/g) ?? []).length, 2);
  assert.equal((html.match(/<rect/g) ?? []).length, 1);
  const one = renderToStaticMarkup(h(DailyLinePlot, { ...props, points: [points[0]], active: null }));
  assert.equal((one.match(/border-radius:50%/g) ?? []).length, 1);

  const press = (active, key) => {
    const row = DailyLinePlot({ ...props, active }).props.children[0];
    const plot = row.props.children[1];
    plot.type(plot.props).props.onKeyDown({ key, preventDefault() {} });
    return moves.pop();
  };
  assert.deepEqual([press(null, 'ArrowLeft'), press(0, 'ArrowLeft'), press(3, 'ArrowRight'), press(2, 'Home'), press(0, 'End'), press(1, 'Tab')], [2, 0, 3, 0, 3, undefined]);
});

test('글자는 11px 이상', () => {
  const sizes = [...page(sample()).matchAll(/font-size:([\d.]+)px/g)].map((m) => Number(m[1]));
  assert.ok(sizes.length > 0 && Math.min(...sizes) >= 11, String(Math.min(...sizes)));
});

test('자정: 한국 날짜가 바뀌면 알리고, 어제 캐시는 숨긴 채 새로 불러온다', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse('2026-12-28T23:59:50+09:00') });
  const listeners = new Map();
  const target = { addEventListener: (type, fn) => listeners.set(type, fn), removeEventListener: (type) => listeners.delete(type) };
  global.document = target; global.window = target;
  t.after(() => { delete global.document; delete global.window; });

  const seen = [];
  const stop = subscribeKstDay(() => seen.push(kstToday()));
  const cached = ga4QueryKeys.visitors('30d', null, true, kstToday());
  assert.match(page(sample(), cached), /217/);
  t.mock.timers.tick(9_000);
  assert.deepEqual(seen, []);
  t.mock.timers.tick(2_000);
  assert.deepEqual(seen, ['2026-12-29']);
  const html = page(sample(), cached);
  assert.match(html, /불러오는 중/);
  assert.doesNotMatch(html, /217|2026-11-29/);
  t.mock.timers.tick(86_400_000);
  assert.deepEqual(seen, ['2026-12-29', '2026-12-30'], '다음 날도 이어서 알린다');
  listeners.get('visibilitychange')(); // 절전에서 돌아온 화면
  assert.equal(seen.length, 3);
  stop();
  assert.equal(listeners.size, 0);
  t.mock.timers.tick(86_400_000);
  assert.equal(seen.length, 3, '정리 뒤에는 타이머가 남지 않는다');
  assert.equal(msToNextKstDay(Date.parse('2026-12-29T00:00:00+09:00')), 86_401_000);
});

test('자정 직후 서버가 아직 어제면 횟수를 정해 다시 조회한다', () => {
  const at = (dataUpdateCount, errorUpdateCount = 0, data = sample()) => ({ state: { data, dataUpdateCount, errorUpdateCount } });
  assert.equal(dateLagInterval(at(1), '2026-12-29'), 60_000);
  assert.equal(dateLagInterval(at(3), '2026-12-29'), false);
  assert.equal(dateLagInterval(at(1, 2), '2026-12-29'), false);
  assert.equal(dateLagInterval(at(1), '2026-12-28'), false);
  assert.equal(dateLagInterval(at(1), '2026-12-27'), false);
  assert.equal(dateLagInterval({ state: { data: undefined, dataUpdateCount: 0, errorUpdateCount: 1 } }, '2026-12-29'), false);
});

test('로그인 복귀: 출처 합이 0이어도 날짜별 값·첫 페이지를 숨기지 않고, 모두 0일 때만 기록 없음', () => {
  const render = (item, partial) => {
    const base = sample().inflow.data;
    const bySource = [{ source: 'nid.naver.com', medium: 'referral', sessions: 0, daily: [], landings: [], ...item }];
    return page(sample({ inflow: ok({ ...base, partial, loginReturn: { ...base.loginReturn, bySource } }) })).split('로그인 복귀 진단')[1].split('표시하지 않는 항목')[0];
  };
  const day = (sessions) => [{ date: '2026-12-28', sessions }];

  const mismatch = render({ daily: day(3), landings: [{ path: '/a', sessions: 2 }, { path: null, sessions: 1 }, { path: null, sessions: 1 }] }, true);
  assert.match(mismatch, /role="slider"/);
  assert.match(text(mismatch), /일부만 집계된 값입니다.*출처 합계 0세션과 날짜별 합계 3세션이 다릅니다.*\/a/);
  assert.doesNotMatch(mismatch, /기간 내 기록 없음/);

  for (const [item, partial] of [[{ daily: day(0) }, true], [{ daily: day(null) }, false], [{ daily: [] }, false]]) {
    const html = render(item, partial);
    assert.doesNotMatch(html, /기간 내 기록 없음/);
    assert.match(html, /첫 페이지별 수치를 확인할 수 없습니다/);
  }
  const empty = render({ daily: day(0) }, false);
  assert.match(empty, /기간 내 기록 없음/);
  assert.doesNotMatch(empty, /role="slider"/);
});
