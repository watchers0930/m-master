/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, Response */
// SEO 직접 확인 판정(설계서 §2.2 판정표·§7): 리디렉션·SSRF·색인·헤딩·링크·JSON-LD. 대상 사이트는 전부 가짜(fetch 주입).
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { collectDirect } = require('../direct/collect.ts');
const { judgeDirect, STRUCTURED_DATA_NOTE } = require('../direct/judge.ts');
const { BlockedAddressError } = require('../../net/safe-fetch.ts');
const { site, html, redirect, hang, deps } = require('./direct-fixtures.cjs');

const H = 'site.example', P = `https://${H}/p`;
async function judge(routes, { urls = [P], provider = [], extra = {} } = {}) {
  const s = site(routes);
  const cp = await collectDirect({ host: H, urls }, null, deps(s, extra));
  const byKey = Object.fromEntries(judgeDirect(cp, { targets: urls, final: true, providerPages: provider }).map((j) => [j.key, j]));
  return { byKey, cp, calls: s.calls };
}

test('HTTPS 리디렉션: 301·308 같은 호스트(경로·쿼리 보존) → pass, 302 → warning, 다른 호스트 → unknown, HTTP 그대로 → fail', async () => {
  const q = `https://${H}/p?x=1`;
  for (const [status, expected] of [[301, 'pass'], [308, 'pass'], [302, 'warning'], [307, 'warning']]) {
    const { byKey } = await judge({ [`http://${H}/p?x=1`]: redirect(q, status) }, { urls: [q] });
    assert.equal(byKey.https_redirect.status, expected, String(status));
  }
  const lost = await judge({ [`http://${H}/p`]: redirect(`https://${H}/`, 301) });
  assert.equal(lost.byKey.https_redirect.status, 'warning', '경로를 잃으면 pass 가 아니다');
  const cross = await judge({ [`http://${H}/p`]: redirect(`https://www.${H}/p`, 301) });
  assert.deepEqual([cross.byKey.https_redirect.status, cross.byKey.https_redirect.observation.reason], ['unknown', 'cross_host_redirect']);
  const plain = await judge({ [`http://${H}/p`]: () => html('<h1>x</h1>') });
  assert.equal(plain.byKey.https_redirect.status, 'fail');
  assert.ok(!plain.calls.includes(`https://www.${H}/p`));
});

test('SSRF: 사설 IP·DNS 재바인딩(연결 순간 차단) → unknown(blocked_address), 4홉 → unknown, 시간초과 → unknown', async () => {
  const blocked = () => { throw new TypeError('fetch failed', { cause: new BlockedAddressError() }); };
  const b = await judge({ [P]: blocked, [`http://${H}/p`]: blocked, [`https://${H}/robots.txt`]: blocked });
  for (const key of ['robots_allowed', 'https_redirect', 'indexability']) {
    assert.equal(b.byKey[key].status, 'unknown', key); assert.equal(b.byKey[key].observation.reason, 'blocked_address', key);
  }
  const pre = site({ [P]: () => html('x') });
  const cp = await collectDirect({ host: H, urls: [P] }, null, { fetchImpl: pre.fetchImpl, publicCheck: async () => false });
  assert.equal(pre.calls.length, 0, '공개 주소가 아니면 한 번도 요청하지 않는다');
  assert.equal(judgeDirect(cp, { targets: [P], final: true, providerPages: [] }).find((j) => j.key === 'indexability').observation.reason, 'blocked_address');
  const hops = await judge({ [P]: redirect(`${P}1`), [`${P}1`]: redirect(`${P}2`), [`${P}2`]: redirect(`${P}3`), [`${P}3`]: redirect(`${P}4`), [`${P}4`]: () => html('<h1>x</h1>') });
  assert.deepEqual([hops.byKey.indexability.status, hops.byKey.indexability.observation.reason], ['unknown', 'too_many_redirects']);
  const slow = await judge({ [P]: hang }, { extra: { budgetMs: 10_000 } });
  assert.deepEqual([slow.byKey.indexability.status, slow.byKey.indexability.observation.reason], ['unknown', 'timeout']);
});

test('색인: meta noindex·X-Robots-Tag(UA 범위) 조합', async () => {
  const cases = [
    [html('<meta name="robots" content="noindex,follow"><h1>a</h1>'), 'fail'],
    [html('<meta name="MINTEQ-SEO-Check" content="none">'), 'fail'],
    [html('<meta name="googlebot" content="noindex">'), 'pass'],
    [html('<h1>a</h1>', { 'x-robots-tag': 'noindex' }), 'fail'],
    [html('<h1>a</h1>', { 'x-robots-tag': 'googlebot: noindex, nofollow' }), 'pass'],
    [html('<h1>a</h1>', { 'x-robots-tag': 'googlebot: noarchive, minteq-seo-check: noindex' }), 'fail'],
    [html('<h1>a</h1>', { 'x-robots-tag': 'unavailable_after: 25 Jun 2030 15:00:00 PST, noindex' }), 'fail'],
    [html('<h1>a</h1>'), 'pass'],
  ];
  for (const [res, expected] of cases) {
    const { byKey } = await judge({ [P]: () => res.clone() });
    assert.equal(byKey.indexability.status, expected, JSON.stringify([...res.headers]));
  }
  const pdf = await judge({ [P]: () => new Response('%PDF', { status: 200, headers: { 'content-type': 'application/pdf' } }) });
  assert.deepEqual([pdf.byKey.indexability.status, pdf.byKey.indexability.observation.reason], ['unknown', 'not_html']);
  const s5 = await judge({ [P]: () => new Response('x', { status: 503 }) });
  assert.deepEqual([s5.byKey.indexability.status, s5.byKey.indexability.observation.reason], ['unknown', 'http_5xx']);
});

test('헤딩: h1 → h3 건너뛰기는 warning(최초 위치), HTML 없음은 unknown', async () => {
  const skip = await judge({ [P]: () => html('<h1>a</h1><h2>b</h2><h2>c</h2><h4>d</h4><h1>e</h1><h3>f</h3>') });
  assert.equal(skip.byKey.heading_structure.status, 'warning');
  assert.deepEqual(skip.byKey.heading_structure.observation.detail, { from: 2, to: 4, index: 3 });
  const good = await judge({ [P]: () => html('<h1>a</h1><h2>b</h2><h3>c</h3><h2>d</h2>') });
  assert.equal(good.byKey.heading_structure.status, 'pass');
  const tpl = await judge({ [P]: () => html('<h1>a</h1><template><h4>x</h4></template><h2>b</h2>') });
  assert.equal(tpl.byKey.heading_structure.status, 'pass', 'template 안은 문서 구조가 아니다');
  const none = await judge({ [P]: () => new Response('x', { status: 200, headers: { 'content-type': 'image/png' } }) });
  assert.equal(none.byKey.heading_structure.status, 'unknown');
});

test('내부 링크: 중복·fragment·mailto·자기 자신·외부 제외, 4xx → fail, 일부 시간초과 + 실패 없음 → unknown, 0개 → not_applicable', async () => {
  const body = `<a href="#top">t</a><a href="/p">self</a><a href="mailto:a@b.c">m</a><a href="tel:1">t</a><a href="javascript:void(0)">j</a>
    <a href="https://other.example/x">ext</a><a href="/a#x">a</a><a href="/a">a2</a><a href="/b">b</a>`;
  const ok = await judge({ [P]: () => html(body), [`https://${H}/a`]: () => html('a'), [`https://${H}/b`]: () => html('b') });
  assert.equal(ok.byKey.internal_links.status, 'pass');
  assert.deepEqual(ok.cp.links.map((l) => l.url), [`https://${H}/a`, `https://${H}/b`]);
  assert.ok(!ok.calls.some((u) => u.includes('other.example') || u.startsWith('mailto')));
  const broken = await judge({ [P]: () => html(body), [`https://${H}/a`]: () => html('a') }); // /b → 404
  assert.equal(broken.byKey.internal_links.status, 'fail');
  assert.deepEqual(broken.byKey.internal_links.affectedUrls, [`https://${H}/b`]);
  assert.deepEqual(broken.byKey.internal_links.sample, { checked: 2, failed: 1, unknown: 0, limit: 20 });
  const partial = await judge({ [P]: () => html(body), [`https://${H}/a`]: () => html('a'), [`https://${H}/b`]: hang }, { extra: { budgetMs: 10_000 } });
  assert.equal(partial.byKey.internal_links.status, 'unknown');
  assert.equal(partial.byKey.internal_links.observation.reason, 'timeout');
  // <base href> 가 다른 호스트를 가리켜도 그 호스트는 요청하지 않는다(내부 = 페이지 호스트)
  const based = await judge({ [P]: () => html('<base href="https://other.example/"><a href="/x">x</a>') });
  assert.ok(!based.calls.some((u) => u.includes('other.example')));
  assert.equal(based.byKey.internal_links.status, 'not_applicable');
  const zero = await judge({ [P]: () => html('<a href="#x">x</a><a href="mailto:a@b">m</a>') });
  assert.equal(zero.byKey.internal_links.status, 'not_applicable');
});

test('내부 링크: 페이지당 20개 상한(문서 순서), 페이지 간 같은 URL 은 1회만 요청', async () => {
  const many = [...Array(30)].map((_, i) => `<a href="/l${i}">${i}</a>`).join('');
  const routes = { [P]: () => html(many), [`https://${H}/q`]: () => html('<a href="/l0">again</a><a href="/p">p</a>') };
  for (let i = 0; i < 30; i++) routes[`https://${H}/l${i}`] = () => html('ok');
  const { cp, calls, byKey } = await judge(routes, { urls: [P, `https://${H}/q`] });
  assert.equal(cp.pages[0].html.links.length, 20);
  assert.equal(cp.pages[0].html.unchecked, 10);
  assert.deepEqual(cp.links.slice(0, 3).map((l) => l.url), [`https://${H}/l0`, `https://${H}/l1`, `https://${H}/l2`]);
  assert.equal(calls.filter((u) => u === `https://${H}/l0`).length, 1, '두 페이지에 있는 링크도 1회');
  assert.equal(calls.filter((u) => u === P).length, 1, '대상 페이지와 같은 링크는 페이지 결과를 재사용');
  assert.ok(!calls.includes(`https://${H}/l25`));
  assert.equal(byKey.internal_links.status, 'pass');
});

test('JSON-LD: 유효 → pass, 구문 오류 → fail, microdata·JSON-LD 모두 없음 → not_applicable, microdata 오류 미확인 → unknown. note 문구', async () => {
  const ld = (t) => `<script type="application/ld+json">${t}</script>`;
  const valid = await judge({ [P]: () => html(ld('{"@context":"https://schema.org","@type":"Organization"}')) });
  assert.equal(valid.byKey.structured_data.status, 'pass');
  assert.equal(valid.byKey.structured_data.note, STRUCTURED_DATA_NOTE);
  const broken = await judge({ [P]: () => html(ld('{"@type": "Organization",}')) });
  assert.equal(broken.byKey.structured_data.status, 'fail');
  const none = await judge({ [P]: () => html('<h1>plain</h1><script>var x = {"a":1}</script>') });
  assert.equal(none.byKey.structured_data.status, 'not_applicable');
  const micro = await judge({ [P]: () => html('<div itemscope itemtype="https://schema.org/Thing"></div>') });
  assert.deepEqual([micro.byKey.structured_data.status, micro.byKey.structured_data.observation.reason], ['unknown', 'partial']);
  const page = (checks) => [{ url: P, status: 200, title: null, description: null, canonical: null, h1: null, checks }];
  const microOk = await judge({ [P]: () => html('<div itemscope></div>' + ld('{}')) }, { provider: page({ has_micromarkup: true, has_micromarkup_errors: false }) });
  assert.equal(microOk.byKey.structured_data.status, 'pass');
  const microBad = await judge({ [P]: () => html('<div itemscope></div>') }, { provider: page({ has_micromarkup: true, has_micromarkup_errors: true }) });
  assert.equal(microBad.byKey.structured_data.status, 'fail');
  const tpl = await judge({ [P]: () => html(`<template>${ld('{bad')}</template>`) });
  assert.equal(tpl.byKey.structured_data.status, 'not_applicable', 'template 안의 스크립트는 문서 데이터가 아니다');
});
