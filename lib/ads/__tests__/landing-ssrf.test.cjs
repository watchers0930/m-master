/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, Response */
// codex 4차 HIGH: 랜딩 읽기 첫 요청이 SSRF 검사를 거치지 않았다(리다이렉트만 검사). 내부·특수 주소는 fetch 를 한 번도 부르지 않는다.
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { getText } = require('../extensions/pages.ts');
const { isPublicHost, publicAddress } = require('../../net/public-host.ts');

test('내부·메타데이터·http·비표준 포트·다른 호스트 주소는 요청하지 않는다', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return new Response('x', { status: 200 }); };
  for (const [url, host] of [
    ['http://127.0.0.1:8080/admin', '127.0.0.1'],
    ['http://169.254.169.254/latest/meta-data/', '169.254.169.254'],
    ['https://10.0.0.1/private', '10.0.0.1'],
    ['https://[::1]:8443/admin', '[::1]'],
    ['https://localhost/x', 'localhost'],
    ['http://vestra.ai.kr/', 'vestra.ai.kr'],
    ['https://vestra.ai.kr:8443/', 'vestra.ai.kr'],
    ['https://user:pw@vestra.ai.kr/', 'vestra.ai.kr'],
    ['https://evil.example/', 'vestra.ai.kr'],
  ]) assert.equal(await getText(url, host, fetchImpl, 1000), null, url);
  assert.equal(calls, 0);
});

test('공개 주소 판정: 사설·루프백·링크로컬·IPv4 매핑은 거절, 공인은 통과', async () => {
  for (const ip of ['10.1.2.3', '127.0.0.1', '169.254.169.254', '192.168.0.1', '::1', '::ffff:127.0.0.1', 'fe80::1']) assert.equal(publicAddress(ip), false, ip);
  for (const ip of ['8.8.8.8', '2606:4700:4700::1111']) assert.equal(publicAddress(ip), true, ip);
  assert.equal(await isPublicHost('127.0.0.1'), false);
  assert.equal(await isPublicHost('internal'), false);
  assert.equal(await isPublicHost('a.localhost'), false);
});
