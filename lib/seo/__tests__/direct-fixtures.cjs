/* global Response, module */
// SEO 직접 확인 테스트용 가짜 사이트 — 실제 대상 사이트에 요청하지 않는다. 주소별 응답 표 + 부른 주소 기록.

/** routes: { [url]: (init) => Response | Promise<Response> }. 없는 주소는 404. */
function site(routes) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(String(url));
    const r = routes[String(url)];
    return r ? r(init) : new Response('not found', { status: 404 });
  };
  return { fetchImpl, calls };
}
const html = (body, headers = {}) => new Response(`<!doctype html><html><head></head><body>${body}</body></html>`,
  { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', ...headers } });
const redirect = (to, status = 301) => () => new Response(null, { status, headers: { location: to } });
const hang = (init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
const deps = (s, extra = {}) => ({ fetchImpl: s.fetchImpl, publicCheck: async () => true, ...extra });

module.exports = { site, html, redirect, hang, deps };
