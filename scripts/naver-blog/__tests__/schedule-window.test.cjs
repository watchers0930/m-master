/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, __dirname */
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

test('발행 버튼 직전에 마감이 지났으면 게시하지 않는다(시작 때 통과해도, codex 12차 HIGH)', async () => {
  const calls = [];
  const api = { verify: async () => { calls.push('verify'); return { ok: true }; }, fail: async (_i, o, r) => { calls.push(['fail', o, r]); },
    complete: async () => { calls.push('complete'); } };
  let deadline = new Date(Date.now() + 60_000);
  let clicked = false;
  // publish.ts publishOne 과 같은 계약: 확인 단계 예외는 잡아서 { success:false, cause } 로 돌려준다
  const publish = async (_item, hooks, progress) => {
    deadline = new Date(Date.now() - 1);
    try { await hooks.beforePublish(); } catch (cause) { return { success: false, error: 'x', cause, publishClicked: progress.publishClicked }; }
    clicked = true; return { success: true, url: 'u' };
  };
  const item = { id: 'c1', claim: { token: 't' } };
  const run = createClaimRun(item, { api, dryRun: false, deadlineMs: 5000, retryDelayMs: 1, publish, notAfter: () => deadline });
  const result = await run.run();
  assert.deepEqual(result, { status: 'not_posted', reason: 'late_schedule' });
  assert.equal(clicked, false);
  assert.deepEqual(calls.at(-1), ['fail', 'not_posted', 'late_schedule']);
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
