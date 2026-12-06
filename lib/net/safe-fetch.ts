// lib/net/safe-fetch.ts — 연결하는 순간의 IP 를 검사하는 fetch(SSRF 방지).
// 경위: 요청 전에 DNS 를 확인하는 방식은 연결 때 DNS 를 다시 풀어 재바인딩에 뚫렸고(codex 4·5차 HIGH), 직접 짠 node:http 클라이언트는
//   101·205·비표준 상태·압축·프록시 처리에서 다시 HIGH 가 났다(독립 검토 6차) → 검증된 HTTP 클라이언트 undici(Node 내장 fetch 의 원본)를 쓰고
//   그 연결기(Agent)의 lookup 에만 IP 검사를 끼운다. 응답 처리는 표준 fetch 와 같고, 직접 만든 Agent 는 환경변수 프록시를 타지 않는다.
// IP 를 직접 쓴 주소는 lookup 을 거치지 않으므로 연결 전에 따로 검사한다. 리다이렉트는 따라가지 않는다(호출부가 같은 호스트만 따라감).
// 사용처: lib/ads/extensions/pages.ts(랜딩·사이트맵·링크 생존·전환 추적 설치 확인).
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { isIP } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";
import { publicAddress } from "./public-host";

const LOOKUP_TIMEOUT_MS = 3000;

export class BlockedAddressError extends Error {
  constructor() { super("blocked_address"); this.name = "BlockedAddressError"; }
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;
type Resolver = (hostname: string, options: { all: true }, cb: (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void) => void;

/** 연결기 lookup 훅 — DNS 결과가 하나라도 비공개 주소면 거절, 3초 안에 답이 없으면 거절. 테스트용으로 resolver 를 바꿀 수 있다. */
export function guardedLookup(resolver: Resolver = dnsLookup as unknown as Resolver) {
  return (hostname: string, options: object, callback: LookupCallback) => {
    let done = false;
    const finish: LookupCallback = (err, address, family) => { if (!done) { done = true; clearTimeout(timer); callback(err, address, family); } };
    const timer = setTimeout(() => finish(Object.assign(new Error("lookup_timeout"), { code: "ETIMEOUT" }), ""), LOOKUP_TIMEOUT_MS);
    resolver(hostname, { all: true }, (err, addresses) => {
      if (err) return finish(err, "");
      const list = Array.isArray(addresses) ? addresses : [];
      if (!list.length || list.some((a) => !publicAddress(a.address))) return finish(new BlockedAddressError(), "");
      if ((options as { all?: boolean }).all) return finish(null, list);
      return finish(null, list[0].address, list[0].family);
    });
  };
}

const agentFor = (resolver?: Resolver) => new Agent({ connect: { lookup: guardedLookup(resolver) as never } });
const sharedAgent = agentFor();

/** GET 전용 fetch. redirect 는 늘 'manual'(3xx 를 그대로 돌려준다). resolver 는 테스트에서만 넘긴다. */
export async function safeFetch(
  input: string | URL,
  init: { headers?: Record<string, string>; signal?: AbortSignal; method?: string } = {},
  resolver?: Resolver,
): Promise<Response> {
  const url = new URL(String(input));
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new BlockedAddressError();
  const literal = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(literal) && !publicAddress(literal)) throw new BlockedAddressError();
  const res = await undiciFetch(url, {
    method: init.method ?? "GET",
    headers: init.headers,
    signal: init.signal,
    redirect: "manual",
    dispatcher: resolver ? agentFor(resolver) : sharedAgent,
  });
  return res as unknown as Response;
}
