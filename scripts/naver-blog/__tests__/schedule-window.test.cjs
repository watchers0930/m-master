/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, __dirname, setTimeout */
// 12-06: 러너가 잠들어 있으면 예약 작업이 깨어나는 즉시(새벽·다음 날) 게시했다. 예약 실행은 cron 시각부터 3시간 안에서만 게시한다.
require('../../../lib/visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { scheduleWindow, fetchRunCreatedAt } = require('../schedule-window.ts');

const { createClaimRun } = require('../flow.ts');
const at = iso => new Date(iso);
const CREATED = '2026-12-07T00:03:00Z'; // 월 09:03 KST 에 만들어진 예약 실행

test('예약 실행: 실행이 만들어진 시각부터 3시간 안만 게시, 그 마감을 돌려준다', () => {
  assert.deepEqual(scheduleWindow('schedule', CREATED, at('2026-12-07T00:03:00Z')), { ok: true, notAfter: at('2026-12-07T03:03:00Z') });
  assert.deepEqual(scheduleWindow('schedule', CREATED, at('2026-12-07T03:02:59Z')).ok, true);
  assert.deepEqual(scheduleWindow('schedule', CREATED, at('2026-12-07T03:03:00Z')), { ok: false, reason: 'late_schedule' });
  // 월요일 실행을 수요일 예약 시간대에 다시 돌려도 원래 생성 시각 기준이라 막힌다(codex 12차 MED-3)
  assert.deepEqual(scheduleWindow('schedule', CREATED, at('2026-12-09T00:10:00Z')), { ok: false, reason: 'late_schedule' });
});

test('수동 실행은 마감 없음, 생성 시각을 못 읽은 예약 실행은 게시하지 않는다', () => {
  assert.deepEqual(scheduleWindow('workflow_dispatch', null, at('2026-12-08T15:00:00Z')), { ok: true, notAfter: null });
  assert.deepEqual(scheduleWindow(undefined, undefined, at('2026-12-08T15:00:00Z')), { ok: true, notAfter: null }, '로컬 직접 실행');
  for (const v of [null, undefined, '', 'garbage'])
    assert.deepEqual(scheduleWindow('schedule', v, at('2026-12-07T00:10:00Z')), { ok: false, reason: 'schedule_unreadable' }, String(v));
});

test('fetchRunCreatedAt: 러너 값으로 이 실행만 조회, 실패·형식 오류는 null(닫힌 쪽)', async () => {
  const env = { GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '123', GITHUB_TOKEN: 't' };
  const calls = [];
  const ok = async (url, init) => { calls.push([url, init.headers.authorization]); return { ok: true, json: async () => ({ created_at: CREATED }) }; };
  assert.equal(await fetchRunCreatedAt(env, ok), CREATED);
  assert.deepEqual(calls, [['https://api.github.com/repos/o/r/actions/runs/123', 'Bearer t']]);
  assert.equal(await fetchRunCreatedAt({ ...env, GITHUB_RUN_ID: '1/../2' }, ok), null);
  assert.equal(await fetchRunCreatedAt({ ...env, GITHUB_TOKEN: '' }, ok), null);
  assert.equal(await fetchRunCreatedAt(env, async () => ({ ok: false, json: async () => ({}) })), null);
  assert.equal(await fetchRunCreatedAt(env, async () => { throw new Error('net'); }), null);
  assert.equal(await fetchRunCreatedAt(env, async () => ({ ok: true, json: async () => ({ created_at: 5 }) })), null);
});

test('예약 마감은 시간 상한 하나로 합쳐진다: verify·다이얼로그 대기 중 마감이 지나면 최종 클릭이 막힌다(codex 12·13차 HIGH)', async () => {
  const mk = () => { const calls = []; return { calls, api: { verify: async () => { calls.push('verify'); return { ok: true }; },
    fail: async (_i, o, r) => { calls.push(['fail', o, r]); }, complete: async () => { calls.push('complete'); } } }; };
  const item = { id: 'c1', claim: { token: 't' } };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // publish.ts clickPublish 와 같은 구조: beforePublish(verify) → 첫 클릭 → 대기 → [동기] cancelled 확인 → 최종 클릭
  const fakePublish = state => async (_item, hooks, progress) => {
    try { await hooks.beforePublish(); } catch (cause) { return { success: false, error: 'x', cause, publishClicked: false }; }
    await sleep(40); // verify 응답 지연 + 다이얼로그 2초 대기 역할
    if (progress.cancelled) return { success: false, error: 'cancelled', cause: null, publishClicked: false };
    progress.publishClicked = true; state.finalClicks++;
    return { success: true, url: 'u' };
  };
  // 1) 시작 때는 마감 전(20ms 남음) — 대기 중 마감 → 최종 클릭 없음, not_posted:late_schedule
  let a = mk(), state = { finalClicks: 0 };
  let result = await createClaimRun(item, { api: a.api, dryRun: false, deadlineMs: 5000, retryDelayMs: 1, publish: fakePublish(state),
    notAfter: () => new Date(Date.now() + 20) }).run();
  assert.deepEqual(result, { status: 'not_posted', reason: 'late_schedule' });
  await sleep(60);
  assert.equal(state.finalClicks, 0, '마감 뒤 늦게 도착한 최종 클릭도 막힌다');
  assert.ok(!a.calls.includes('complete'));
  // 2) 이미 마감이 지났으면 게시 단계에 들어가지 않는다
  a = mk(); state = { finalClicks: 0 };
  result = await createClaimRun(item, { api: a.api, dryRun: false, deadlineMs: 5000, retryDelayMs: 1, publish: fakePublish(state),
    notAfter: () => new Date(Date.now() - 1) }).run();
  assert.deepEqual(result, { status: 'not_posted', reason: 'late_schedule' });
  // 3) 마감이 넉넉하면 정상 게시, 상한 사유는 기존 timeout 그대로
  a = mk(); state = { finalClicks: 0 };
  result = await createClaimRun(item, { api: a.api, dryRun: false, deadlineMs: 5000, retryDelayMs: 1, publish: fakePublish(state),
    notAfter: () => new Date(Date.now() + 3_600_000) }).run();
  assert.deepEqual(result, { status: 'published', url: 'u' });
  a = mk(); state = { finalClicks: 0 };
  result = await createClaimRun(item, { api: a.api, dryRun: false, deadlineMs: 20, retryDelayMs: 1, publish: fakePublish(state),
    notAfter: () => new Date(Date.now() + 3_600_000) }).run();
  assert.deepEqual(result, { status: 'not_posted', reason: 'timeout' }, '마감보다 글 상한이 먼저면 timeout');
});

test('타이머 콜백이 늦게 돌아도(이벤트 루프 지연) 상한 시각이 지나면 최종 클릭이 막힌다(codex 14차 HIGH)', async () => {
  const { assertNotCancelled } = require('../publish.ts');
  assert.throws(() => assertNotCancelled({ publishClicked: false, deadlineAt: 1000 }, 1000), { name: 'PublishCancelled' });
  assert.doesNotThrow(() => assertNotCancelled({ publishClicked: false, deadlineAt: 1000 }, 999));
  assert.throws(() => assertNotCancelled({ publishClicked: false, cancelled: true }, 0), { name: 'PublishCancelled' });
  const calls = [];
  const api = { verify: async () => ({ ok: true }), fail: async (_i, o, r) => { calls.push(['fail', o, r]); }, complete: async () => { calls.push('complete'); } };
  let finalClicks = 0;
  // 실제 clickPublish 와 같은 순서: verify → (이벤트 루프가 마감을 넘겨 막힘) → [동기] assertNotCancelled → 클릭 표시
  const publish = async (_item, hooks, progress) => {
    try {
      await hooks.beforePublish();
      const until = Date.now() + 60; while (Date.now() < until) { /* 이벤트 루프 점유 — 타이머 콜백이 아직 못 돎 */ }
      assertNotCancelled(progress);
      progress.publishClicked = true; finalClicks++;
      return { success: true, url: 'u' };
    } catch (cause) { return { success: false, error: 'x', cause, publishClicked: progress.publishClicked }; }
  };
  const result = await createClaimRun({ id: 'c1', claim: { token: 't' } }, { api, dryRun: false, deadlineMs: 5000, retryDelayMs: 1, publish,
    notAfter: () => new Date(Date.now() + 20) }).run();
  assert.deepEqual(result, { status: 'not_posted', reason: 'late_schedule' });
  assert.equal(finalClicks, 0);
  assert.ok(!calls.includes('complete'));
});

test('실제 clickPublish 는 클릭 표시 바로 앞, 최종 클릭 전에 assertNotCancelled 로 판정한다(테스트 대역이 실제 배선을 대표하는지, codex 15차 LOW)', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '../publish.ts'), 'utf8');
  const body = src.slice(src.indexOf('async function clickPublish'), src.indexOf('// 단일 콘텐츠 발행'));
  const check = body.indexOf('assertNotCancelled(progress);');
  const mark = body.indexOf('progress.publishClicked = true;');
  const finalClick = body.indexOf('locator(FINAL_PUBLISH).click()');
  assert.ok(check > 0 && mark > check && finalClick > mark, '판정 → 클릭 표시 → 최종 클릭 순서');
  assert.ok(!/await/.test(body.slice(check, mark)), '판정과 클릭 표시 사이에 await 가 없다(같은 동기 구간)');
});

test('기준 시각을 한 번만 읽어 마감이 밀리지 않는다(codex 15차 MED)', async () => {
  const realNow = Date.now;
  let t = 1000; Date.now = () => { const v = t; t = 1500; return v; }; // 첫 조회 1000, 이후 1500
  try {
    let seen;
    const publish = async (_i, _h, progress) => { seen = progress.deadlineAt; return { success: false, error: 'x', cause: null, publishClicked: false }; };
    const api = { verify: async () => ({ ok: true }), fail: async () => {}, complete: async () => {} };
    await createClaimRun({ id: 'c1', claim: { token: 't' } }, { api, dryRun: false, deadlineMs: 600_000, retryDelayMs: 1, publish,
      notAfter: () => new Date(1100) }).run();
    assert.ok(seen <= 1100, `deadlineAt=${seen} 는 예약 마감 1100 을 넘지 않는다`);
  } finally { Date.now = realNow; }
});

test('워크플로는 이벤트·토큰·dry-run 입력을 env 로만 넘기고 main.ts 가 claim 전에 판정한다', () => {
  const yml = fs.readFileSync(path.resolve(__dirname, '../../../.github/workflows/publish-naver-blog.yml'), 'utf8');
  assert.match(yml, /PUBLISH_TRIGGER: \$\{\{ github\.event_name \}\}/);
  assert.match(yml, /GITHUB_TOKEN: \$\{\{ github\.token \}\}/);
  assert.match(yml, /actions: read/);
  assert.match(yml, /DRY_RUN_INPUT: \$\{\{ inputs\.dry_run \}\}/);
  const run = yml.slice(yml.indexOf('Run blog publish worker'));
  assert.ok(!/run:[\s\S]*\$\{\{/.test(run.slice(run.indexOf('run: |'))), 'run: 본문에 표현식을 직접 넣지 않는다');
  const main = fs.readFileSync(path.resolve(__dirname, '../main.ts'), 'utf8');
  assert.ok(main.indexOf('scheduleWindow(') > 0 && main.indexOf('scheduleWindow(') < main.indexOf('worker.run()'), '판정은 claim 전');
});

test('로그인 버튼은 12-06 개편된 화면(보이는 #loginBtn_column·#loginBtn_row)을 잡고 옛 submit 버튼에만 기대지 않는다', () => {
  const { LOGIN_BUTTON_SELECTOR } = require('../login.ts');
  for (const id of ['#loginBtn_column:visible', '#loginBtn_row:visible']) assert.ok(LOGIN_BUTTON_SELECTOR.includes(id), id);
  assert.ok(!/type="submit"/.test(LOGIN_BUTTON_SELECTOR), '새 화면 버튼은 type=button');
  const src = fs.readFileSync(path.resolve(__dirname, '../login.ts'), 'utf8');
  assert.ok(!/log\\\\\.login\[type="submit"\]'\)\.click/.test(src), '옛 선택자 단독 클릭 제거');
  assert.match(src, /#loginStay/, '로그인 상태 유지');
});

test('본문 끝 커서는 focusTextEnd 한 곳에서만 잡는다(가운데 클릭으로 문장 중간 입력, 12-06 dry-run 실측)', () => {
  for (const f of ['../editor.ts', '../editor-body.ts']) {
    const src = fs.readFileSync(path.resolve(__dirname, f), 'utf8');
    assert.ok(!/\.se-section-text'\)\.last\(\)\.click\(\)/.test(src), `${f}: 마지막 텍스트 영역을 직접 클릭하지 않는다`);
  }
  const fmt = fs.readFileSync(path.resolve(__dirname, '../editor-format.ts'), 'utf8');
  assert.match(fmt, /export async function focusTextEnd[\s\S]*?position: \{ x: Math\.max\(1, box\.width - 2\), y: Math\.max\(1, box\.height - 2\) \}[\s\S]*?press\('End'\)/);
});

test('표 구분선은 칸이 여럿이어도 인식하고, 줄 머리 번호는 키 입력 없이 넣는다(12-06 dry-run 실측 2건)', async () => {
  const body = fs.readFileSync(path.resolve(__dirname, '../editor-body.ts'), 'utf8');
  const re = new RegExp(body.match(/const TABLE_SEPARATOR_RE = \/(.+)\/;/)[1]);
  for (const ok of ['|------|--------|--------|', '|---|', '| :--- | ---: | :-: |']) assert.ok(re.test(ok), ok);
  for (const no of ['| 근저당 설정 | 새로운 근저당 2억 |', '|abc|', '||']) assert.ok(!re.test(no), no);
  const { insertLeadingMarker } = require('../editor-format.ts');
  const calls = [];
  const page = { keyboard: { insertText: async t => { calls.push(t); } } };
  assert.equal(await insertLeadingMarker(page, '2. 주요 권리 항목 점검'), '주요 권리 항목 점검');
  assert.equal(await insertLeadingMarker(page, '10) 열 번째'), '열 번째');
  assert.equal(await insertLeadingMarker(page, '2026년 최신 동향'), '2026년 최신 동향');
  assert.equal(await insertLeadingMarker(page, '• 소유권: 확인'), '• 소유권: 확인');
  assert.deepEqual(calls, ['2. ', '10) ']);
});

test('표 빈 칸 보존, 강조로 감싼 줄 머리 번호도 키 입력 없이(codex 16차 MED 2건)', async () => {
  const { tableCells, typeWithFormatting } = require('../editor-format.ts');
  assert.deepEqual(tableCells('|근저당||확인|'), ['근저당', '', '확인']);
  assert.deepEqual(tableCells('| 권리 | 금액 | 비고 |'), ['권리', '금액', '비고']);
  const ev = [];
  const fl = { locator: () => ({ first: () => ({ click: async () => {}, isVisible: async () => false }), click: async () => {}, isVisible: async () => false }) };
  const page = { frameLocator: () => fl, waitForTimeout: async () => {},
    keyboard: { insertText: async t => ev.push(['insert', t]), type: async t => ev.push(['type', t]), press: async k => ev.push(['press', k]) } };
  await typeWithFormatting(page, '**1. 첫 항목** 설명');
  const firstText = ev.find(e => e[0] === 'insert' || e[0] === 'type');
  assert.deepEqual(firstText, ['insert', '1. '], '강조 안 번호도 insertText');
  assert.ok(ev.some(e => e[0] === 'type' && e[1] === '첫 항목'));
  ev.length = 0;
  await typeWithFormatting(page, '본문 **2. 가운데** 번호');
  assert.ok(!ev.some(e => e[0] === 'insert'), '줄 머리가 아니면 그대로 입력');
});

test('게시 때 승인·검사 밖 고정 문구를 붙이지 않는다(블로그·카페, 12-06 대장 결정)', () => {
  const read = p => fs.readFileSync(path.resolve(__dirname, p), 'utf8');
  for (const [file, banned] of [['../publish.ts', /insertVestraFooter|insertDivider/], ['../editor.ts', /VESTRA \||vestra-plum|insertVestraFooter/],
    ['../../../lib/publish/naver-cafe.ts', /CAFE_FOOTER/], ['../../../lib/publish/naver-cafe-content.ts', /CAFE_FOOTER|VESTRA \|/]])
    assert.ok(!banned.test(read(file)), file);
  assert.match(read('../../../lib/publish/naver-cafe.ts'), /const htmlBody = buildNaverCafeContent\(opts\.content, \[\]\);/);
  assert.ok(!/footer_appended|서비스 안내 푸터/.test(read('../../../lib/content/publish-payload.ts') + read('../../../app/(dashboard)/content/manage/components/ChannelPayloadPreview.tsx')), '미리보기도 푸터 안내 없음');
});

test('표는 진짜 표 모듈용 칸 행렬로 — 머리글 칸 수 기준, 빈 칸 보존, 강조 제거, 상한(12-07 대장 지적: 글자 표가 어긋남)', () => {
  const { tableMatrix } = require('../editor-table.ts');
  assert.deepEqual(tableMatrix(['| 항목 | 확인 |', '|---|---|', '| 근저당 | **필수** |']), [['항목', '확인'], ['근저당', '필수']]);
  assert.deepEqual(tableMatrix(['| a | b | c |', '|---|---|---|', '| 1 | | 3 |', '| 4 |']), [['a', 'b', 'c'], ['1', '', '3'], ['4', '', '']], '모자란 칸은 빈 칸');
  assert.deepEqual(tableMatrix(['| a | b |', '|---|---|', '| 1 | 2 | 3 |']), [['a', 'b'], ['1', '2']], '남는 칸은 버림');
  const wide = tableMatrix(['|' + Array.from({ length: 12 }, (_, i) => ` h${i} `).join('|') + '|', '|---|', ...Array.from({ length: 40 }, () => '| x |')]);
  assert.equal(wide[0].length, 8); assert.equal(wide.length, 31, '열 8·행 30(머리글 제외) 상한');
});

test('발행기 본문은 글자 표가 아니라 표 모듈 함수를 쓴다', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '../editor-body.ts'), 'utf8');
  assert.match(src, /import \{ typeTableBlock \} from '\.\/editor-table'/);
  assert.ok(!/│/.test(fs.readFileSync(path.resolve(__dirname, '../editor-format.ts'), 'utf8')), "옛 '│' 글자 표 제거");
});
