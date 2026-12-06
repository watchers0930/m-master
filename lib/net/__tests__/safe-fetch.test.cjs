/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, AbortSignal */
// codex 4·5차 HIGH(SSRF) 재설계 검증: 확인과 연결 사이 틈(DNS 재바인딩) 없이, 연결하는 순간의 주소를 검사한다.
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { safeFetch, guardedLookup, BlockedAddressError } = require('../safe-fetch.ts');

async function localServer() {
  let hits = 0;
  const server = http.createServer((_req, res) => { hits++; res.end('secret'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { port: server.address().port, hits: () => hits, close: () => new Promise((r) => server.close(r)) };
}

test('IP 를 직접 쓴 내부 주소는 연결하지 않는다', async () => {
  const s = await localServer();
  try {
    await assert.rejects(safeFetch(`http://127.0.0.1:${s.port}/`), BlockedAddressError);
    assert.equal(s.hits(), 0);
  } finally { await s.close(); }
});

test('DNS 재바인딩: 이름이 연결 순간 사설 IP 로 풀리면 연결 전에 거절한다', async () => {
  const s = await localServer();
  const rebinding = (_h, _o, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }]);
  try {
    await assert.rejects(safeFetch(`http://rebind.example:${s.port}/`, {}, rebinding), BlockedAddressError);
    assert.equal(s.hits(), 0, '서버까지 요청이 가지 않았다');
  } finally { await s.close(); }
});

test('결과 중 하나라도 비공개면 거절, 전부 공개면 통과', async () => {
  const run = (addrs, all) => new Promise((r) => guardedLookup((_h, _o, cb) => cb(null, addrs))('x.example', { all }, (err, a) => r({ err, a })));
  assert.ok((await run([{ address: '8.8.8.8', family: 4 }, { address: '10.0.0.1', family: 4 }], true)).err instanceof BlockedAddressError);
  assert.ok((await run([{ address: '169.254.169.254', family: 4 }], false)).err instanceof BlockedAddressError);
  const ok = await run([{ address: '8.8.8.8', family: 4 }], false);
  assert.equal(ok.err, null); assert.equal(ok.a, '8.8.8.8');
});

test('DNS 가 답하지 않으면 시간 초과로 끝난다(크론이 멈추지 않게)', async () => {
  const silent = () => {};
  const r = await new Promise((resolve) => guardedLookup(silent)('slow.example', {}, (err) => resolve(err)));
  assert.equal(r.code, 'ETIMEOUT');
});

test('실제 공개 사이트는 정상으로 읽는다(표준 Response 변환)', async (t) => {
  let res;
  try { res = await safeFetch('https://vestra.ai.kr/', { headers: { 'User-Agent': 'MINTEQ-test' }, signal: AbortSignal.timeout(15000) }); }
  catch (e) { t.skip(`네트워크 없음: ${e.message}`); return; }
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<html/i);
});
