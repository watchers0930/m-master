/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require */
// 4.5단계 설치 판정 — codex 4차 반례: 주석 속 설치 코드, 일반 단어 s_…, 다섯 개 넘는 후보, 오래된 '설치됨'.
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { classifyTrackingHtml, isTrackingTrusted } = require('../tracking/check.ts');

const KEY = 's_125a653948c7';
const SCRIPT = `<script src="//wcs.naver.net/wcslog.js"></script><script>wcs_add["wa"]="${KEY}";</script>`;

test('주석·설명에만 있는 설치 코드는 설치로 보지 않는다', () => {
  assert.equal(classifyTrackingHtml(`<!-- wcs.naver.net/wcslog.js ${KEY} -->`, KEY).status, 'missing');
  assert.equal(classifyTrackingHtml(`<!-- 예전 코드 ${SCRIPT} -->`, KEY).status, 'missing');
});

test('<pre>·<p> 같은 설명문에 적힌 설치 예시는 설치로 보지 않는다(codex 5차 MED)', () => {
  assert.equal(classifyTrackingHtml(`<pre>설치 예: wcs.naver.net/wcslog.js ${KEY}</pre>`, KEY).status, 'missing');
  assert.equal(classifyTrackingHtml(`<p>wcs_add["wa"]="${KEY}" wcs.naver.net/wcslog.js</p>`, KEY).status, 'missing');
});

test('Next.js 미리 받기(<link rel=preload as=script>) + 컴포넌트 속성의 키는 설치로 본다(12-06 실측 형태)', () => {
  const html = `<link rel="preload" href="https://wcs.naver.net/wcslog.js" as="script"/><script>self.__next_f.push([1,"{\\"waId\\":\\"${KEY}\\"}"])</script>`;
  assert.equal(classifyTrackingHtml(html, KEY).status, 'installed');
});

test('숫자 없는 일반 단어(s_marketing)는 다른 공통키로 보지 않는다', () => {
  assert.equal(classifyTrackingHtml('<script src="//wcs.naver.net/wcslog.js"></script><p>s_marketing</p>', KEY).status, 'script_only');
});

test('후보가 다섯 개를 넘어도 정상 키를 놓치지 않는다(판정 뒤에 목록 자르기)', () => {
  const noise = ['s_aaaa1111', 's_bbbb2222', 's_cccc3333', 's_dddd4444', 's_eeee5555'].join(' ');
  const r = classifyTrackingHtml(`<p>${noise}</p>${SCRIPT}`, KEY);
  assert.equal(r.status, 'installed');
  assert.equal(r.foundKeys[0], KEY);
  assert.ok(r.foundKeys.length <= 5);
});

test('설치됨이라도 3일 넘게 다시 확인하지 않았으면 믿지 않는다', () => {
  const now = new Date('2026-12-20T00:00:00Z');
  const verified = { state: 'verified' };
  assert.equal(isTrackingTrusted({ status: 'installed', checkedAt: '2026-12-18T00:00:00Z' }, verified, now), true);
  assert.equal(isTrackingTrusted({ status: 'installed', checkedAt: '2026-12-10T00:00:00Z' }, verified, now), false);
  assert.equal(isTrackingTrusted({ status: 'installed', checkedAt: 'garbage' }, verified, now), false);
  assert.equal(isTrackingTrusted({ status: 'mismatch', checkedAt: '2026-12-19T00:00:00Z' }, verified, now), false);
  assert.equal(isTrackingTrusted(null, verified, now), false);
});

test('설치됨 + 최근 확인이어도 네이버 집계 검증이 없으면 믿지 않는다 — 과거 installed 자동 승격 금지(minteq §2.2)', () => {
  const now = new Date('2026-12-20T00:00:00Z');
  const fresh = { status: 'installed', checkedAt: '2026-12-19T00:00:00Z' };
  for (const v of [{ state: 'unverified' }, { state: 'unknown' }, null, undefined]) assert.equal(isTrackingTrusted(fresh, v, now), false, JSON.stringify(v));
  assert.equal(isTrackingTrusted(fresh, { state: 'verified' }, now), true);
});

test('상태 문구: 검증됨 / 사이트에 설치됨 (네이버 집계 미확인) / 확인 오래됨', () => {
  const { trackingStatusText, TRACKING_LABEL } = require('../tracking/check.ts');
  const now = new Date('2026-12-20T00:00:00Z');
  const fresh = { status: 'installed', checkedAt: '2026-12-19T00:00:00Z' }, old = { ...fresh, checkedAt: '2026-12-01T00:00:00Z' };
  assert.equal(trackingStatusText(fresh, { state: 'verified' }, now), '검증됨');
  assert.equal(trackingStatusText(fresh, { state: 'unverified' }, now), '사이트에 설치됨 (네이버 집계 미확인)');
  assert.equal(TRACKING_LABEL.installed, '사이트에 설치됨 (네이버 집계 미확인)');
  assert.match(trackingStatusText(old, { state: 'verified' }, now), /오래됨/);
  assert.equal(trackingStatusText(null, { state: 'verified' }, now), null);
});

test('구글 애널리틱스(gtag.js)만 있으면 태그 관리자가 아니다(독립 검토 MED)', () => {
  assert.equal(classifyTrackingHtml('<script async src="https://www.googletagmanager.com/gtag/js?id=G-X"></script>', KEY).status, 'missing');
  assert.equal(classifyTrackingHtml('<script async src="https://www.googletagmanager.com/gtm.js?id=GTM-X"></script>', KEY).status, 'via_gtm');
});

test('Next.js 페이로드에서 두 번 이스케이프된 키도 찾는다(독립 검토 MED)', () => {
  const payload = JSON.stringify(JSON.stringify({ children: `wcs_add["wa"] = "${KEY}";` }));
  const html = `<link rel="preload" href="https://wcs.naver.net/wcslog.js" as="script"/><script>self.__next_f.push([1,${payload}])</script>`;
  assert.equal(classifyTrackingHtml(html, KEY).status, 'installed');
});

test('스크립트 안 JS 주석에 적힌 키는 설치로 보지 않는다 — https:// 같은 주소는 그대로(codex 배포 후 MED)', () => {
  const tag = '<script src="//wcs.naver.net/wcslog.js"></script>';
  assert.equal(classifyTrackingHtml(`${tag}<script>// example only: wcs_add.wa = \`${KEY}\`;</script>`, KEY).status, 'script_only');
  assert.equal(classifyTrackingHtml(`${tag}<script>/* wcs_add["wa"] = "${KEY}"; */</script>`, KEY).status, 'script_only');
  assert.equal(classifyTrackingHtml(`${tag}<script>wcs_add.wa = \`${KEY}\`; var u = "https://example.com/a";</script>`, KEY).status, 'installed');
  assert.equal(classifyTrackingHtml(`${tag}<script>var u="https://x.example/p"; wcs_add["wa"]="${KEY}";</script>`, KEY).status, 'installed');
});

test('JS 주석 제거는 문자열·정규식·템플릿을 깨지 않고, 따옴표·숫자 바로 뒤 실제 주석은 지운다(codex 배포 후 MED 2건)', () => {
  const tag = '<script src="//wcs.naver.net/wcslog.js"></script>';
  const c = (body) => classifyTrackingHtml(`${tag}<script>${body}</script>`, KEY).status;
  assert.equal(c(`const u='https://example.com/?next=//foo'; wcs_add.wa="${KEY}";`), 'installed');
  assert.equal(c(`const x="/*"; wcs_add.wa="${KEY}"; const y="*/";`), 'installed');
  assert.equal(c(`const r=/[/*]/; wcs_add.wa="${KEY}"; const x="*/";`), 'installed');
  assert.equal(c(`self.__next_f.push([1,${JSON.stringify(JSON.stringify({ url: 'https://example.com/?next=//foo', waId: KEY }))}])`), 'installed');
  assert.equal(c(`const x="x"// wcs_add.wa="${KEY}";`), 'script_only');
  assert.equal(c(`const x=1// wcs_add.wa="${KEY}";`), 'script_only');
});

test('토크나이저: 후치 ++ 뒤 나눗셈, return·if 조건 뒤 정규식, 템플릿 ${} 안 주석·중첩, CR·U+2028 줄 끝(codex 재검토 MED 3건)', () => {
  const tag = '<script src="//wcs.naver.net/wcslog.js"></script>';
  const c = (body) => classifyTrackingHtml(`${tag}<script>${body}</script>`, KEY).status;
  assert.equal(c(`let x=2; x++ / 2; // wcs_add.wa="${KEY}";`), 'script_only');
  assert.equal(c(`function f(){return /[/*]/;}\nwcs_add.wa="${KEY}";`), 'installed');
  assert.equal(c(`if (true) /[/*]/.test("x"); wcs_add.wa="${KEY}";`), 'installed');
  assert.equal(c(`a/b/c; (a) / 2; wcs_add.wa="${KEY}";`), 'installed');
  assert.equal(c('const t = `${ /* wcs_add.wa="' + KEY + '"; */ 1}`;'), 'script_only');
  assert.equal(c('const t = `outer${`//`}`; wcs_add.wa="' + KEY + '";'), 'installed');
  assert.equal(c(`// old key\rwcs_add.wa="${KEY}";`), 'installed');
  assert.equal(c(`// old key\u2028wcs_add.wa="${KEY}";`), 'installed');
});

test('전체 파서 판정: {}/2·obj.return/2·o.if()/2 뒤 주석은 근거 아님, for await 조건 뒤 정규식, 문자열 줄 연속, ld+json·text/plain 제외(codex 재검토 MED·남은 LOW)', () => {
  const tag = '<script src="//wcs.naver.net/wcslog.js"></script>';
  const c = (body, type = '') => classifyTrackingHtml(`${tag}<script${type ? ` type="${type}"` : ''}>${body}</script>`, KEY).status;
  assert.equal(c(`const x = {} / 2; // wcs_add.wa="${KEY}";`), 'script_only');
  assert.equal(c(`const x = function(){} / 2; // wcs_add.wa="${KEY}";`), 'script_only');
  assert.equal(c(`const obj={return:4};\nobj.return / 2; // wcs_add.wa="${KEY}";`), 'script_only');
  assert.equal(c(`const o={if(){return 4}};\no.if() / 2; // wcs_add.wa="${KEY}";`), 'script_only');
  assert.equal(c(`async function f(){\n for await (const x of []) /[/*]/.test("x");\n wcs_add.wa="${KEY}";\n}`), 'installed');
  assert.equal(c(`const x="a${String.fromCharCode(92, 13, 10)}b"; // wcs_add.wa="${KEY}";`), 'script_only');
  assert.equal(c(`{"sku":"${KEY}"}`, 'application/ld+json'), 'script_only');
  assert.equal(c(`wcs_add["wa"]="${KEY}";`, 'text/plain'), 'script_only');
  assert.equal(c(`{"props":{"waId":"${KEY}"}}`, 'application/json'), 'script_only', '일반 JSON 은 근거 아님');
  assert.equal(c(`this is not js "${KEY}"`), 'script_only', '해석 실패한 스크립트는 근거가 아님');
});

test('설치 판정 경계(codex 재검토 MED 4건): 큰 스크립트, 일반 JSON, 실행 모드, data-type', () => {
  const tag = '<script src="//wcs.naver.net/wcslog.js"></script>';
  // 문자열이 아주 많아도 예외 없이 판정(상한 128KB 안: 설치됨 / 상한 밖: 근거로 쓰지 않음 — 최악 시간 제한)
  assert.equal(classifyTrackingHtml(`${tag}<script>wcs_add.wa="${KEY}";${'"";'.repeat(30000)}</script>`, KEY).status, 'installed');
  assert.equal(classifyTrackingHtml(`${tag}<script>wcs_add.wa="${KEY}";${'"";'.repeat(150000)}</script>`, KEY).status, 'script_only');
  assert.equal(classifyTrackingHtml(`<script type="application/json">{"manual":"https://wcs.naver.net/wcslog.js","sku":"${KEY}"}</script>`, KEY).status, 'missing');
  assert.equal(classifyTrackingHtml(`${tag}<script id="__NEXT_DATA__" type="application/json">{"props":{"waId":"${KEY}"}}</script>`, KEY).status, 'installed');
  assert.equal(classifyTrackingHtml(`${tag}<script>import x from "./x.js";\nwcs_add.wa="${KEY}";</script>`, KEY).status, 'script_only');
  assert.equal(classifyTrackingHtml(`${tag}<script type="module">with ({}) {}\nwcs_add.wa="${KEY}";</script>`, KEY).status, 'script_only');
  assert.equal(classifyTrackingHtml(`${tag}<script data-type="text/javascript" type="text/plain">wcs_add.wa="${KEY}";</script>`, KEY).status, 'script_only');
  assert.equal(classifyTrackingHtml(`${tag}<script data-type="text/plain">wcs_add.wa="${KEY}";</script>`, KEY).status, 'installed');
});

test('HTML 은 표준 파서(parse5)로 — 속성 위조·중복 속성·ASCII 공백·문자 참조·따옴표 안 >·깊은 JSON·선형 시간(codex 마지막 검토)', () => {
  const B = '<script src="//wcs.naver.net/wcslog.js"></script>';
  const C = (attrs, body = `globalThis.wa="${KEY}";`) => classifyTrackingHtml(`${B}<script ${attrs}>${body}</script>`, KEY).status;
  assert.equal(C(`data-note=' type="text/javascript"' type="text/plain"`), 'script_only');
  assert.equal(C(`type="application/json" data-note=' id="__NEXT_DATA__"'`, JSON.stringify({ waId: KEY })), 'script_only');
  assert.equal(C('type type="text/plain"'), 'installed');
  assert.equal(C('type=" module "', `await 1; globalThis.wa="${KEY}";`), 'installed');
  assert.equal(C('type=" text/javascript "'), 'script_only');
  assert.equal(C('type="application/json" id="&#95;_NEXT_DATA__"', JSON.stringify({ waId: KEY })), 'installed');
  assert.equal(C('type="text/java&#115;cript"'), 'installed');
  assert.equal(C('data-label=">"'), 'installed');
  const deep = '['.repeat(10000) + '0' + ']'.repeat(10000);
  assert.equal(C('id="__NEXT_DATA__" type="application/json"', `{"deep":${deep},"waId":"${KEY}"}`), 'installed');
  const started = Date.now();
  classifyTrackingHtml('<script>'.repeat(256000), KEY);
  assert.ok(Date.now() - started < 3000, '닫는 태그 없는 2MB 입력도 선형 시간');
});

test('트리를 만들지 않고 토큰만 읽는다 — 깊게 중첩된 요소에서도 선형 시간, <template>·<textarea> 안 스크립트는 제외(codex 최종 HIGH)', () => {
  const started = Date.now();
  classifyTrackingHtml('<div>'.repeat(399999), KEY);
  assert.ok(Date.now() - started < 3000, '<div> 40만 개(2MB)');
  const tag = '<script src="//wcs.naver.net/wcslog.js"></script>';
  assert.equal(classifyTrackingHtml(`${tag}<template><script>wcs_add.wa="${KEY}";</script></template>`, KEY).status, 'script_only');
  assert.equal(classifyTrackingHtml(`${tag}<textarea><script>wcs_add.wa="${KEY}";</script></textarea>`, KEY).status, 'script_only');
  assert.equal(classifyTrackingHtml(`${tag}<script>var s = "</scr" + "ipt>"; wcs_add.wa="${KEY}";</script>`, KEY).status, 'installed');
});

test('분석량 상한으로 최악 시간 제한 + 선형 공백 제거 + 자기 닫힘·외래 내용·select 문맥(codex 최종 HIGH 2·MED 2)', () => {
  const B = '<script src="//wcs.naver.net/wcslog.js"></script>', S = `<script>wcs_add.wa="${KEY}";</script>`;
  const within = (ms, html) => { const t = Date.now(); classifyTrackingHtml(html, KEY); assert.ok(Date.now() - t < ms, `${Date.now() - t}ms`); };
  // 시간 검사는 병렬 테스트 부하를 감안해 넉넉히(단독 실측 0.5초 안팎) — 핵심 보장은 아래 '상한 밖은 해석하지 않음'
  within(10000, `<script type="x${' '.repeat(1999900)}x"></script>`);
  within(10000, '<script>' + Array.from({ length: 149000 }, (_, i) => `let a${i}=0;`).join('') + '</script>');
  within(10000, Array.from({ length: 16 }, () => '<script>' + Array.from({ length: 7000 }, (_, i) => `let a${i}=0;`).join('') + '</script>').join(''));
  const { SCRIPT_PARSE_MAX, PAGE_PARSE_BUDGET } = require('../tracking/script-strings.ts');
  const over = 'x'.repeat(SCRIPT_PARSE_MAX); // 상한을 넘는 스크립트의 키는 근거가 아니다(해석 안 함)
  assert.equal(classifyTrackingHtml(`${B}<script>wcs_add.wa="${KEY}";//${over}</script>`, KEY).status, 'script_only');
  const chunk = Math.floor(PAGE_PARSE_BUDGET / 3) - 7; // 3개 합계가 예산을 거의 다 써서 남은 예산 < 설치 코드 길이
  const filler = `<script>//${'x'.repeat(chunk - 2)}</script>`.repeat(3);
  assert.equal(classifyTrackingHtml(`${B}${filler}${S}`, KEY).status, 'script_only', '페이지 합계 상한을 다 쓰면 뒤 스크립트는 해석 안 함');
  assert.equal(classifyTrackingHtml('<textarea/>' + B + S, KEY).status, 'missing', '<textarea/> 는 닫히지 않아 뒤가 모두 글자');
  for (const pre of ['<svg><style></svg>', '<math><style></math>', '<svg><template/></svg>', '<select><noscript></select>'])
    assert.equal(classifyTrackingHtml(pre + B + S, KEY).status, 'installed', pre);
});

test('속성이 비정상적으로 많은 태그는 토큰화 전에 선형으로 걸러 분석하지 않는다(codex 실측: 6만 개 16초)', () => {
  const t = Date.now();
  assert.equal(classifyTrackingHtml('<div ' + Array.from({ length: 60000 }, (_, i) => 'a' + i).join(' ') + '>', KEY).status, 'unreachable');
  assert.ok(Date.now() - t < 2000, `${Date.now() - t}ms`);
  assert.equal(classifyTrackingHtml('<div ' + Array.from({ length: 400 }, (_, i) => 'a' + i).join(' ') + '>', KEY).status, 'missing', '정상 범위는 그대로 분석');
  assert.equal(classifyTrackingHtml(`<div title="${'a '.repeat(5000)}"></div>`, KEY).status, 'missing', '따옴표 안 공백은 속성이 아님');
});
