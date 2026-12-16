// lib/net/same-host-fetch.ts — 같은 호스트 안에서만 리다이렉트를 따라가는 GET 과 상한 읽기(SSRF·자원 상한).
// 광고 랜딩 읽기(lib/ads/extensions/pages.ts)와 SEO 직접 확인(lib/seo/direct/collect.ts)이 같이 쓴다 — 결과 판정은 하지 않고
// '어디서 무엇이 왜 끊겼는지'만 돌려준다(판정은 호출부).
// - 첫 요청: http(s)·기본 포트(80/443)·사용자 정보 없음·허용 호스트만, 그리고 공개 주소(DNS 결과가 사설·루프백·메타데이터면 거절).
// - 홉마다 연결 순간의 주소 검사는 기본 fetch(safeFetch)가 맡는다(DNS 재바인딩 대비). 리다이렉트는 같은 호스트만,
//   https 로 올리는 이동과 http 로 시작한 경우의 같은 호스트 http(80) 이동만 따라간다.
// - 상한: 홉 수(기본 3)·요청 1회 시간(기본 5초)·응답 크기(readCapped). 시간은 호출부 신호(전체 마감)와 함께 건다.
import { isPublicHost } from "./public-host";
import { safeFetch, BlockedAddressError } from "./safe-fetch";

type Fetch = typeof fetch;
export type HopFailure = "blocked_address" | "cross_host_redirect" | "too_many_redirects" | "timeout" | "read_failed";

export interface SameHostOptions {
  /** 따라가도 되는 호스트(소문자). */
  host: string;
  fetchImpl?: Fetch;
  /** 공개 호스트 사전 확인(테스트에서 바꾼다). */
  publicCheck?: (host: string) => Promise<boolean>;
  maxRedirects?: number;
  timeoutMs?: number;
  userAgent?: string;
  /** false 면 첫 응답(3xx 포함)을 그대로 돌려준다 — HTTP→HTTPS 리디렉션 확인용. */
  follow?: boolean;
  /** 호출부 전체 마감(작업 시간 예산). */
  signal?: AbortSignal;
}

export type SameHostResult =
  | { ok: true; response: Response; finalUrl: string; hops: number }
  | { ok: false; reason: HopFailure; finalUrl: string; hops: number; httpStatus: number | null };

export const DEFAULT_TIMEOUT_MS = 5000;
export const DEFAULT_MAX_REDIRECTS = 3;
const DEFAULT_UA = "MINTEQ-link-check/1.0";

const fail = (reason: HopFailure, finalUrl: string, hops: number, httpStatus: number | null = null): SameHostResult =>
  ({ ok: false, reason, finalUrl, hops, httpStatus });

/** 첫 주소가 허용 범위인가(http(s)·허용 호스트·기본 포트·사용자 정보 없음). */
export function allowedStart(url: string, host: string): URL | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || u.hostname.toLowerCase() !== host || (u.port && u.port !== "443" && u.port !== "80") || u.username || u.password) return null;
  return u;
}

function failureOf(error: unknown): HopFailure {
  const e = error as { name?: string; cause?: unknown } | null;
  if (error instanceof BlockedAddressError || e?.cause instanceof BlockedAddressError) return "blocked_address";
  if (e?.name === "TimeoutError" || e?.name === "AbortError") return "timeout";
  return "read_failed";
}

/** 같은 호스트 안에서만 리다이렉트를 따라간 최종 응답. 실패는 사유와 마지막 주소를 함께 돌려준다. */
export async function fetchSameHost(url: string, options: SameHostOptions): Promise<SameHostResult> {
  const { host, fetchImpl = safeFetch as unknown as Fetch, publicCheck = isPublicHost } = options;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const first = allowedStart(url, host);
  if (!first) return fail("cross_host_redirect", url, 0);
  if (!(await publicCheck(host))) return fail("blocked_address", url, 0);
  let current = first.toString();
  for (let hop = 0; hop <= maxRedirects; hop++) {
    let res: Response;
    try {
      const timeout = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
      res = await fetchImpl(current, {
        redirect: "manual",
        signal: options.signal ? AbortSignal.any([timeout, options.signal]) : timeout,
        headers: { "User-Agent": options.userAgent ?? DEFAULT_UA },
      });
    } catch (error) {
      return fail(failureOf(error), current, hop);
    }
    const location = res.headers.get("location");
    if (options.follow === false || res.status < 300 || res.status >= 400 || !location) return { ok: true, response: res, finalUrl: current, hops: hop };
    await res.body?.cancel().catch(() => {}); // 리다이렉트 본문 오류가 전체를 깨지 않게(codex MED 2차)
    let next: URL;
    try { next = new URL(location, current); } catch { return fail("read_failed", current, hop, res.status); }
    // https 로 올리는 것과, http 로 시작했다면 같은 호스트 http(80) 안의 이동도 따라간다(독립 검토 LOW).
    const okScheme = next.protocol === "https:" ? (!next.port || next.port === "443") : next.protocol === "http:" && first.protocol === "http:" && (!next.port || next.port === "80");
    if (!okScheme || next.hostname.toLowerCase() !== host || next.username || next.password) return fail("cross_host_redirect", next.toString(), hop + 1, res.status);
    current = next.toString();
  }
  return fail("too_many_redirects", current, maxRedirects + 1);
}

/** 본문을 max 바이트까지만 읽는다. 넘으면 읽기를 끊고 truncated=true. */
export async function readCapped(res: Response, max: number): Promise<{ text: string; truncated: boolean }> {
  if (!res.body) return { text: "", truncated: false };
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
    if (size > max) { truncated = true; await reader.cancel().catch(() => {}); break; }
  }
  return { text: new TextDecoder().decode(Buffer.concat(chunks).subarray(0, max)), truncated };
}
