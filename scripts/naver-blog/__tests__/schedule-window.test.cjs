/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, __dirname */
// 12-06: 러너가 잠들어 있으면 예약 작업이 깨어나는 즉시(새벽·다음 날) 게시했다. 예약 실행은 cron 시각부터 3시간 안에서만 게시한다.
require('../../../lib/visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { scheduleWindow } = require('../schedule-window.ts');

const CRON = '0 0 * * 1,3,5'; // 월·수·금 00:00 UTC = 09:00 KST
const at = iso => new Date(iso);

test('예약 실행: 예약 요일·시각부터 3시간 안만 게시한다', () => {
  assert.deepEqual(scheduleWindow('schedule', CRON, at('2026-12-07T00:00:00Z')), { ok: true }); // 월 09:00 KST
  assert.deepEqual(scheduleWindow('schedule', CRON, at('2026-12-07T02:59:59Z')), { ok: true }); // 월 11:59 KST
  assert.deepEqual(scheduleWindow('schedule', CRON, at('2026-12-07T03:00:00Z')), { ok: false, reason: 'late_schedule' }); // 월 12:00 KST
  assert.deepEqual(scheduleWindow('schedule', CRON, at('2026-12-07T14:00:00Z')), { ok: false, reason: 'late_schedule' }); // 월 23시 KST
  // 월요일 작업이 화요일 아침(같은 시각대)에 깨어나도 화요일은 예약 요일이 아니다
  assert.deepEqual(scheduleWindow('schedule', CRON, at('2026-12-08T00:30:00Z')), { ok: false, reason: 'late_schedule' });
  assert.deepEqual(scheduleWindow('schedule', CRON, at('2026-12-06T23:59:00Z')), { ok: false, reason: 'late_schedule' }); // 예약 직전
});

test('자정을 넘는 시간대도 예약 요일 기준으로 판정한다', () => {
  const late = '0 23 * * 0'; // 일 23:00 UTC
  assert.deepEqual(scheduleWindow('schedule', late, at('2026-12-07T01:30:00Z')), { ok: true }); // 월 01:30 UTC = 일 23시 + 2.5h
  assert.deepEqual(scheduleWindow('schedule', late, at('2026-12-07T02:00:00Z')), { ok: false, reason: 'late_schedule' });
  assert.deepEqual(scheduleWindow('schedule', '0 0 * * 7', at('2026-12-06T01:00:00Z')), { ok: true }, '요일 7 은 일요일');
});

test('수동 실행은 시간대와 무관, 읽을 수 없는 cron 의 예약 실행은 게시하지 않는다', () => {
  assert.deepEqual(scheduleWindow('workflow_dispatch', undefined, at('2026-12-08T15:00:00Z')), { ok: true });
  assert.deepEqual(scheduleWindow(undefined, undefined, at('2026-12-08T15:00:00Z')), { ok: true }, '로컬 직접 실행');
  for (const cron of [undefined, '', '0 0 * *', '0 0-2 * * 1', '0 0,1 * * 1', '0 0 1 * *', '0 0 * * mon', '0 24 * * 1', '0 0 * * 8'])
    assert.deepEqual(scheduleWindow('schedule', cron, at('2026-12-07T00:10:00Z')), { ok: false, reason: 'schedule_unreadable' }, String(cron));
});

test('워크플로는 이벤트·cron·dry-run 입력을 env 로만 넘기고 main.ts 가 claim 전에 판정한다', () => {
  const yml = fs.readFileSync(path.resolve(__dirname, '../../../.github/workflows/publish-naver-blog.yml'), 'utf8');
  assert.match(yml, /PUBLISH_TRIGGER: \$\{\{ github\.event_name \}\}/);
  assert.match(yml, /PUBLISH_SCHEDULE: \$\{\{ github\.event\.schedule \}\}/);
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
