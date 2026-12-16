/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, Response */
// lib/net/same-host-fetch.ts — 홉마다 공개 주소·같은 호스트·HTTPS 승격만·홉/시간/크기 상한(설계서 §7 리디렉션·SSRF).
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fetchSameHost, readCapped } = require('../same-host-fetch.ts');
const { safeFetch, BlockedAddressError } = require('../safe-fetch.ts');

const H = 'site.example';
const yes = async () => true;
/** 주소별 응답 표. 함수면 (init) => Response. 부른 주소를 기록한다. */
function site(routes) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(String(url));
    const r = routes[String(url)];
    if (!r) return new Response('nf', { status: 404 });
    return typeof r === 'function' ? r(init) : r();
  };
  return { fetchImpl, calls };
}
const redirect = (to, status = 301) => () => new Response(null, { status, headers: { location: to } });
const ok = (body = 'ok') => () => new Response(body, { status: 200 });

test('첫 주소가 다른 호스트·비표준 포트·사용자 정보·비 http(s)면 요청하지 않는다', async () => {
  const s = site({});
  for (const url of [`https://evil.example/`, `https://${H}:8443/`, `https://u:p@${H}/`, `ftp://${H}/`, 'not a url']) {
    const r = await fetchSameHost(url, { host: H, fetchImpl: s.fetchImpl, publicCheck: yes });
    assert.equal(r.ok, false, url);
  }
  assert.equal(s.calls.length, 0);
});

test('공개 주소 사전 확인에 실패하면 blocked_address 이고 요청하지 않는다', async () => {
  const s = site({ [`https://${H}/`]: ok() });
  const r = await fetchSameHost(`https://${H}/`, { host: H, fetchImpl: s.fetchImpl, publicCheck: async () => false });
  assert.deepEqual([r.ok, r.reason, s.calls.length], [false, 'blocked_address', 0]);
});

test('DNS 재바인딩: 연결 순간 사설 IP 로 풀리면 blocked_address(실제 safeFetch 연결기)', async () => {
  const rebinding = (_h, _o, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }]);
  const r = await fetchSameHost('http://rebind.example/', { host: 'rebind.example', publicCheck: yes, fetchImpl: (u, i) => safeFetch(u, i, rebinding) });
  assert.deepEqual([r.ok, r.reason], [false, 'blocked_address']);
  // 홉 도중의 차단(연결기 오류)도 같은 사유
  const s = site({ [`https://${H}/`]: redirect(`https://${H}/next`), [`https://${H}/next`]: () => { throw new TypeError('fetch failed', { cause: new BlockedAddressError() }); } });
  const hop = await fetchSameHost(`https://${H}/`, { host: H, fetchImpl: s.fetchImpl, publicCheck: yes });
  assert.deepEqual([hop.ok, hop.reason, hop.hops], [false, 'blocked_address', 1]);
});

test('같은 호스트 리디렉션 3홉은 따라가고 4홉은 too_many_redirects', async () => {
  const chain = (n) => Object.fromEntries([...Array(n)].map((_, i) => [`https://${H}/${i}`, redirect(`https://${H}/${i + 1}`)]).concat([[`https://${H}/${n}`, ok('end')]]));
  const three = site(chain(3));
  const r3 = await fetchSameHost(`https://${H}/0`, { host: H, fetchImpl: three.fetchImpl, publicCheck: yes });
  assert.equal(r3.ok, true); assert.equal(r3.hops, 3); assert.equal(await r3.response.text(), 'end');
  const four = site(chain(4));
  const r4 = await fetchSameHost(`https://${H}/0`, { host: H, fetchImpl: four.fetchImpl, publicCheck: yes });
  assert.deepEqual([r4.ok, r4.reason], [false, 'too_many_redirects']);
  assert.equal(four.calls.length, 4, '4번째 리디렉션 대상은 요청하지 않는다');
});

test('다른 호스트·https→http 하향은 따라가지 않고, http→https 승격은 따라간다', async () => {
  const s = site({
    [`https://${H}/a`]: redirect('https://other.example/a'),
    [`https://${H}/b`]: redirect(`http://${H}/b`),
    [`http://${H}/c`]: redirect(`https://${H}/c`),
    [`https://${H}/c`]: ok(),
  });
  const a = await fetchSameHost(`https://${H}/a`, { host: H, fetchImpl: s.fetchImpl, publicCheck: yes });
  assert.deepEqual([a.ok, a.reason, a.finalUrl], [false, 'cross_host_redirect', 'https://other.example/a']);
  const b = await fetchSameHost(`https://${H}/b`, { host: H, fetchImpl: s.fetchImpl, publicCheck: yes });
  assert.deepEqual([b.ok, b.reason], [false, 'cross_host_redirect']);
  const c = await fetchSameHost(`http://${H}/c`, { host: H, fetchImpl: s.fetchImpl, publicCheck: yes });
  assert.deepEqual([c.ok, c.finalUrl], [true, `https://${H}/c`]);
  assert.ok(!s.calls.includes('https://other.example/a'));
});

test('follow:false 면 첫 3xx 응답을 그대로 돌려준다(HTTP→HTTPS 확인용)', async () => {
  const s = site({ [`http://${H}/`]: redirect(`https://${H}/`, 308) });
  const r = await fetchSameHost(`http://${H}/`, { host: H, fetchImpl: s.fetchImpl, publicCheck: yes, follow: false });
  assert.equal(r.ok, true); assert.equal(r.response.status, 308); assert.equal(s.calls.length, 1);
});

test('요청 시간 상한을 넘기면 timeout', async () => {
  const hang = (init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
  const s = site({ [`https://${H}/slow`]: hang });
  const started = Date.now();
  const r = await fetchSameHost(`https://${H}/slow`, { host: H, fetchImpl: s.fetchImpl, publicCheck: yes, timeoutMs: 50 });
  assert.deepEqual([r.ok, r.reason], [false, 'timeout']);
  assert.ok(Date.now() - started < 2000);
});

test('readCapped 는 상한까지만 읽고 넘으면 truncated', async () => {
  const big = await readCapped(new Response('x'.repeat(5000)), 1000);
  assert.equal(big.text.length, 1000); assert.equal(big.truncated, true);
  const small = await readCapped(new Response('abc'), 1000);
  assert.deepEqual(small, { text: 'abc', truncated: false });
});
