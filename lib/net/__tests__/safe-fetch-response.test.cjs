/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, AbortSignal */
// 독립 검토 6차 HIGH 2건: 직접 짠 클라이언트는 205·999 응답에 프로세스가 죽고, 101 Upgrade 에 영원히 멈췄다(undici 로 재설계).
// 응답 처리만 보려고 이 파일에서는 '공개 주소' 판정을 통과로 바꿔 safeFetch 가 로컬 raw 서버에 붙게 한다(주소 검사는 safe-fetch.test.cjs 가 본다).
require('../../visibility/__tests__/register.cjs');
require.cache[require.resolve('../public-host.ts')] = { exports: { publicAddress: () => true, isPublicHost: async () => true } };
const { test } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const http = require('node:http');
const zlib = require('node:zlib');
const { safeFetch } = require('../safe-fetch.ts');

const toLocal = (_h, _o, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }]);
async function rawServer(reply) {
  const server = net.createServer((sock) => { sock.on('error', () => {}); sock.once('data', () => reply(sock)); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { port: server.address().port, close: () => new Promise((r) => { server.close(r); }) };
}

for (const [name, head] of [
  ['205 + 본문', 'HTTP/1.1 205 Reset\r\nContent-Length: 2\r\n\r\nok'],
  ['999 비표준 상태', 'HTTP/1.1 999 X\r\nContent-Length: 0\r\n\r\n'],
  ['101 Upgrade 후 연결 유지', 'HTTP/1.1 101 Switching\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n'],
]) {
  test(`${name}: 프로세스가 죽지 않고 제한 시간 안에 끝난다`, async () => {
    const s = await rawServer((sock) => sock.write(head));
    const started = Date.now();
    try {
      const outcome = await safeFetch(`http://raw.example:${s.port}/`, { signal: AbortSignal.timeout(3000) }, toLocal)
        .then(async (r) => { await r.body?.cancel().catch(() => {}); return `응답 ${r.status}`; }, (e) => `오류 ${e.name}`);
      assert.ok(Date.now() - started < 4500, `${outcome} — 너무 오래 걸림`);
    } finally { await s.close(); }
  });
}

test('gzip 으로 보내는 서버도 본문을 풀어서 읽는다(독립 검토 LOW)', async () => {
  const server = http.createServer((_req, res) => { res.writeHead(200, { 'content-encoding': 'gzip', 'content-type': 'text/html' }); res.end(zlib.gzipSync('<html>wcs.naver.net/wcslog.js</html>')); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const r = await safeFetch(`http://gz.example:${server.address().port}/`, {}, toLocal);
    assert.match(await r.text(), /wcslog\.js/);
  } finally { await new Promise((r) => server.close(r)); }
});

test('302 의 location 은 그대로 돌려준다(리다이렉트는 호출부가 같은 호스트만 따라감)', async () => {
  const server = http.createServer((_req, res) => { res.writeHead(302, { location: '/next' }); res.end(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const r = await safeFetch(`http://rd.example:${server.address().port}/`, {}, toLocal);
    assert.equal(r.status, 302); assert.equal(r.headers.get('location'), '/next');
  } finally { await new Promise((r) => server.close(r)); }
});
