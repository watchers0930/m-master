// lib/net/safe-fetch.ts — 연결하는 순간의 IP 를 검사하는 fetch 대용(SSRF 방지, codex 4·5차 HIGH → 재설계).
// 요청 전에 DNS 를 확인하고 fetch 가 다시 DNS 를 푸는 방식은 그 사이에 주소가 바뀌면(DNS 재바인딩) 뚫린다.
// 여기서는 node:http(s) 의 lookup 훅에서 '실제로 연결할 주소'를 검사하고, 사설·루프백·메타데이터 등이면 연결 자체를 거절한다.
// IP 를 직접 쓴 주소는 lookup 을 거치지 않으므로 연결 전에 따로 검사한다. 리다이렉트는 따라가지 않는다(호출부가 직접 다룸).
// 응답은 표준 Response(본문 스트림)라 fetch 를 쓰던 곳에 그대로 넣을 수 있다. 사용처: lib/ads/extensions/pages.ts(랜딩·사이트맵·설치 확인).
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { publicAddress } from "./public-host";

const LOOKUP_TIMEOUT_MS = 3000;

export class BlockedAddressError extends Error {
  constructor() { super("blocked_address"); this.name = "BlockedAddressError"; }
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/** node:http lookup 훅 — DNS 결과가 하나라도 비공개 주소면 거절, 시간 초과도 거절. 테스트용으로 resolver 를 바꿀 수 있다. */
export function guardedLookup(resolver: typeof dnsLookup = dnsLookup) {
  return (hostname: string, options: object, callback: LookupCallback) => {
    let done = false;
    const finish: LookupCallback = (err, address, family) => { if (!done) { done = true; clearTimeout(timer); callback(err, address, family); } };
    const timer = setTimeout(() => finish(Object.assign(new Error("lookup_timeout"), { code: "ETIMEOUT" }), ""), LOOKUP_TIMEOUT_MS);
    resolver(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return finish(err, "");
      const list = (Array.isArray(addresses) ? addresses : []) as LookupAddress[];
      if (!list.length || list.some((a) => !publicAddress(a.address))) return finish(new BlockedAddressError(), "");
      if ((options as { all?: boolean }).all) return finish(null, list);
      return finish(null, list[0].address, list[0].family);
    });
  };
}

function toHeaders(raw: http.IncomingHttpHeaders): Headers {
  const h = new Headers();
  for (const [k, v] of Object.entries(raw)) {
    if (Array.isArray(v)) for (const item of v) h.append(k, item);
    else if (v !== undefined) h.set(k, String(v));
  }
  return h;
}

/** GET 전용 fetch 대용. redirect 는 늘 'manual'(3xx 응답을 그대로 돌려준다). */
export function safeFetch(input: string | URL, init: { headers?: Record<string, string>; signal?: AbortSignal; method?: string } = {}, resolver?: typeof dnsLookup): Promise<Response> {
  return new Promise((resolve, reject) => {
    let url: URL;
    try { url = new URL(String(input)); } catch (e) { reject(e); return; }
    if (url.protocol !== "https:" && url.protocol !== "http:") { reject(new BlockedAddressError()); return; }
    const literal = url.hostname.replace(/^\[|\]$/g, "");
    if (isIP(literal) && !publicAddress(literal)) { reject(new BlockedAddressError()); return; }
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.request(url, {
      method: init.method ?? "GET",
      headers: init.headers,
      lookup: guardedLookup(resolver) as unknown as typeof dnsLookup,
      signal: init.signal,
    }, (res) => {
      const body = Readable.toWeb(res) as unknown as ReadableStream<Uint8Array>;
      const status = res.statusCode ?? 0;
      resolve(new Response(status === 204 || status === 304 ? null : body, { status, headers: toHeaders(res.headers) }));
    });
    req.on("error", reject);
    req.end();
  });
}
