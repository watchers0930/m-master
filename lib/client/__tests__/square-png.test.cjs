/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, Buffer, Blob */
// 이미지 시안 내려받기 변환(lib/client/square-png.ts, 설계서 §3.4) — 가짜 canvas로 640 그리기·MIME·5MB·크기 불일치·close()·URL 해제를 고정한다.
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const sp = require('../square-png.ts');

function pngBytes(w, h, total = 33) {
  const b = Buffer.alloc(total); Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(b);
  b.writeUInt32BE(13, 8); b.write('IHDR', 12); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
  return b;
}
const b64 = (w, h) => pngBytes(w, h).toString('base64');

function fakes(opts = {}) {
  const log = { draws: [], closed: 0, canvas: null, smoothing: null };
  const createBitmap = async () => {
    if (opts.decodeFail) throw Error('browser private detail');
    return { width: opts.bw ?? 1024, height: opts.bh ?? 1024, close: () => { log.closed += 1; } };
  };
  const createCanvas = (w, h) => {
    const canvas = {
      width: w, height: h,
      getContext: () => (opts.noCtx ? null : {
        set imageSmoothingQuality(v) { log.smoothing = v; }, imageSmoothingEnabled: false,
        drawImage: (...args) => log.draws.push(args.slice(1)),
      }),
      toBlob: (cb, type) => {
        log.type = type;
        if (opts.nullBlob) return cb(null);
        const bytes = opts.outBytes ?? pngBytes(640, 640);
        cb(new Blob([bytes], { type: opts.outType ?? 'image/png' }));
      },
    };
    log.canvas = canvas;
    return canvas;
  };
  return { log, deps: { createBitmap, createCanvas } };
}

test('plan·check: 순수 판정', () => {
  assert.deepEqual(sp.planSquareOutput(1024, 1024), { ok: true });
  for (const [w, h] of [[1024, 1536], [0, 0], [-1, -1], [NaN, NaN], [1.5, 1.5]]) assert.equal(sp.planSquareOutput(w, h).ok, false);
  assert.equal(sp.checkOutputBlob('image/png', 1000, 640, 640), null);
  assert.equal(sp.checkOutputBlob('image/jpeg', 1000, 640, 640), 'mime');
  assert.equal(sp.checkOutputBlob('image/png', 5_000_001, 640, 640), 'too_large');
  assert.equal(sp.checkOutputBlob('image/png', 5_000_000, 640, 640), null, '정확히 5MB는 허용');
  assert.equal(sp.checkOutputBlob('image/png', NaN, 640, 640), 'too_large');
  assert.equal(sp.checkOutputBlob('image/png', 0, 640, 640), 'size_mismatch');
  assert.equal(sp.checkOutputBlob('image/png', 1000, 640, 641), 'size_mismatch');
});

test('정상: 640×640으로 그리고 PNG Blob 반환, bitmap close·canvas 해제', async () => {
  const { log, deps } = fakes();
  const blob = await sp.toSquarePngBlob(b64(1024, 1024), deps);
  assert.equal(blob.type, 'image/png');
  assert.deepEqual(log.draws, [[0, 0, 640, 640]]);
  assert.equal(log.type, 'image/png');
  assert.equal(log.smoothing, 'high');
  assert.equal(log.closed, 1);
  assert.deepEqual([log.canvas.width, log.canvas.height], [0, 0], 'canvas 버퍼 해제');
});

test('입력 거부: PNG 아님·정사각 아님·1024 아님·b64 손상 → 디코딩 전 중단', async () => {
  for (const input of [b64(1024, 1536), b64(512, 512), 'not-base64!', '', Buffer.from('JFIF....').toString('base64'), null]) {
    const { log, deps } = fakes();
    await assert.rejects(sp.toSquarePngBlob(input, deps), (e) => e instanceof sp.SquarePngError && e.message === '변환에 실패했습니다.');
    assert.equal(log.draws.length, 0);
  }
});

test('출력 거부: 크기 불일치·MIME·5MB·null Blob·ctx 없음·디코더 크기 불일치 — 모두 close 호출', async () => {
  const cases = [
    [{ outBytes: pngBytes(641, 640) }, '변환에 실패했습니다.'],
    [{ outType: 'image/jpeg' }, '변환에 실패했습니다.'],
    [{ outBytes: Buffer.concat([pngBytes(640, 640), Buffer.alloc(5_000_000)]) }, '5MB를 넘어 내려받을 수 없습니다.'],
    [{ outBytes: Buffer.from('garbage') }, '변환에 실패했습니다.'],
    [{ nullBlob: true }, '변환에 실패했습니다.'],
    [{ noCtx: true }, '변환에 실패했습니다.'],
    [{ bw: 512, bh: 512 }, '변환에 실패했습니다.'],
  ];
  for (const [opts, message] of cases) {
    const { log, deps } = fakes(opts);
    await assert.rejects(sp.toSquarePngBlob(b64(1024, 1024), deps), (e) => e instanceof sp.SquarePngError && e.message === message, JSON.stringify(Object.keys(opts)));
    assert.equal(log.closed, 1, 'bitmap은 실패해도 닫는다');
  }
});

test('디코딩 실패의 브라우저 원문은 오류에 싣지 않는다', async () => {
  const { deps } = fakes({ decodeFail: true });
  await assert.rejects(sp.toSquarePngBlob(b64(1024, 1024), deps), (e) => e instanceof sp.SquarePngError && !e.message.includes('private'));
});

test('downloadBlob: a 붙여 클릭·제거, URL은 미뤄서 해제(클릭이 던져도)', () => {
  const events = [];
  const mk = (clickThrows) => {
    const a = { style: {}, click: () => { events.push('click'); if (clickThrows) throw Error('x'); }, remove: () => events.push('remove') };
    return { createElement: () => a, body: { appendChild: (el) => { events.push('append'); assert.equal(el, a); } }, a };
  };
  const urls = { createObjectURL: () => 'blob:1', revokeObjectURL: (u) => events.push(`revoke:${u}`) };
  let deferred;
  const doc = mk(false);
  sp.downloadBlob(new Blob(['x']), 'f.png', { doc, urls, defer: (fn) => { deferred = fn; } });
  assert.deepEqual([doc.a.href, doc.a.download], ['blob:1', 'f.png']);
  assert.deepEqual(events, ['append', 'click', 'remove'], '즉시 revoke하지 않는다');
  deferred();
  assert.equal(events.at(-1), 'revoke:blob:1');
  events.length = 0;
  assert.throws(() => sp.downloadBlob(new Blob(['x']), 'f.png', { doc: mk(true), urls, defer: (fn) => fn() }));
  assert.deepEqual(events, ['append', 'click', 'remove', 'revoke:blob:1'], '클릭 실패에도 정리');
  assert.throws(() => sp.downloadBlob(new Blob(['x']), 'f.png', { doc: {}, urls }), sp.SquarePngError, 'body 없으면 URL 만들지 않고 중단');
});
