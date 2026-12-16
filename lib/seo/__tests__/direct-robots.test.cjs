/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, Response */
// robots.txt 판정(설계서 §7 robots): 그룹 우선순위·가장 긴 매칭·Allow 동률·* $ 패턴·응답 상태별 처리·크기 초과.
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { robotsDecision, ROBOTS_TOKEN } = require('../direct/robots.ts');
const { collectDirect } = require('../direct/collect.ts');
const { judgeDirect } = require('../direct/judge.ts');
const { site, html, deps } = require('./direct-fixtures.cjs');

const R = 'https://site.example/robots.txt';
const allowed = (body, path) => robotsDecision({ httpStatus: 200, reason: null, body, truncated: false }, R, [`https://site.example${path}`]).verdicts[0].allowed;

test('구체 UA 그룹이 * 그룹보다 우선한다(구체 그룹이 비어 있어도 * 를 쓰지 않는다)', () => {
  const body = `User-agent: *\nDisallow: /\n\nUser-agent: ${ROBOTS_TOKEN}\nDisallow: /private\n`;
  assert.equal(allowed(body, '/public'), true);
  assert.equal(allowed(body, '/private/x'), false);
  // 구체 그룹이 규칙 없이 존재하면 전부 허용(* 의 Disallow: / 를 따르지 않음)
  assert.equal(allowed(`User-agent: *\nDisallow: /\n\nUser-agent: MINTEQ-SEO-Check\n`, '/x'), true);
  // 구체 그룹이 없으면 * 그룹
  assert.equal(allowed('User-agent: googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /tmp\n', '/tmp/a'), false);
  assert.equal(allowed('User-agent: googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /tmp\n', '/ok'), true);
});

test('가장 긴 매칭 우선, 같은 길이면 Allow 우선', () => {
  assert.equal(allowed('User-agent: *\nDisallow: /shop\nAllow: /shop/items\n', '/shop/items/1'), true);
  assert.equal(allowed('User-agent: *\nAllow: /shop\nDisallow: /shop/cart\n', '/shop/cart'), false);
  assert.equal(allowed('User-agent: *\nDisallow: /page\nAllow: /page\n', '/page'), true);
  assert.equal(allowed('User-agent: *\nAllow: /page\nDisallow: /page\n', '/page'), true);
});

test('* 와 $ 패턴', () => {
  const body = 'User-agent: *\nDisallow: /*.pdf$\nDisallow: /a*/b\n';
  assert.equal(allowed(body, '/files/x.pdf'), false);
  assert.equal(allowed(body, '/files/x.pdf?dl=1'), true);
  assert.equal(allowed(body, '/abc/b'), false);
  assert.equal(allowed(body, '/b/abc'), true);
});

test('상태별: 404·410·403 → 허용, 503 → unknown(http_5xx), 접근 실패 → unknown', () => {
  for (const s of [404, 410, 403]) {
    const d = robotsDecision({ httpStatus: s, reason: null, body: null, truncated: false }, R, ['https://site.example/x']);
    assert.equal(d.verdicts[0].allowed, true, String(s)); assert.equal(d.basis, 'absent');
  }
  const d503 = robotsDecision({ httpStatus: 503, reason: null, body: null, truncated: false }, R, ['https://site.example/x']);
  assert.deepEqual([d503.verdicts[0].allowed, d503.reason], [null, 'http_5xx']);
  const blocked = robotsDecision({ httpStatus: null, reason: 'blocked_address', body: null, truncated: false }, R, ['https://site.example/x']);
  assert.deepEqual([blocked.verdicts[0].allowed, blocked.reason], [null, 'blocked_address']);
});

test('robots.txt 512KB 초과는 unknown(too_large) — 수집·판정 전 구간', async () => {
  const huge = 'User-agent: *\nDisallow: /x\n' + '#'.repeat(600 * 1024);
  const s = site({ 'https://site.example/robots.txt': () => new Response(huge, { status: 200 }), 'https://site.example/': () => html('<h1>a</h1>') });
  const cp = await collectDirect({ host: 'site.example', urls: ['https://site.example/'] }, null, deps(s));
  const robots = judgeDirect(cp, { targets: ['https://site.example/'], final: true, providerPages: [] })[0];
  assert.equal(robots.status, 'unknown');
  assert.equal(robots.observation.reason, 'too_large');
  assert.equal(robots.note, 'robots 허용은 색인 보장이 아닙니다.');
});

test('robots.txt 가 Disallow 면 fail, 파일 없음(404)이면 pass', async () => {
  const s = site({ 'https://site.example/robots.txt': () => new Response('User-agent: *\nDisallow: /blocked\n', { status: 200 }) });
  const targets = ['https://site.example/blocked', 'https://site.example/open'];
  const cp = await collectDirect({ host: 'site.example', urls: targets }, null, deps(s));
  const robots = judgeDirect(cp, { targets, final: true, providerPages: [] })[0];
  assert.equal(robots.status, 'fail');
  assert.deepEqual(robots.affectedUrls, ['https://site.example/blocked']);
  assert.equal(s.calls.filter((u) => u.endsWith('/robots.txt')).length, 1, 'robots 는 출처당 1회');
  const none = site({});
  const cp2 = await collectDirect({ host: 'site.example', urls: targets }, null, deps(none));
  assert.equal(judgeDirect(cp2, { targets, final: true, providerPages: [] })[0].status, 'pass');
});
