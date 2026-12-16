// lib/seo/direct/collect.ts — SEO 직접 확인의 I/O 계층. 대상 사이트에 robots.txt·페이지·HTTP 첫 응답·내부 링크를 직접 요청해
// 체크포인트(lib/seo/direct/types.ts)를 채운다. 판정은 하지 않는다(judge.ts).
// - 모든 요청은 lib/net/same-host-fetch.ts(홉마다 공개 주소 검사·같은 호스트만·HTTPS 승격만·홉/시간/크기 상한)를 거친다.
// - 이전 체크포인트의 결과는 다시 요청하지 않는다(재시도·다음 점유에서 남은 것만). 같은 URL 결과는 작업 안에서 공유한다.
// - 1회 실행 시간 예산을 넘기면 진행 중 요청을 끊고 done=false 로 돌려준다(다음 점유에서 이어서).
import { fetchSameHost, readCapped, type SameHostOptions } from "@/lib/net/same-host-fetch";
import { isPublicHost } from "@/lib/net/public-host";
import { extractHtml, LINKS_PER_PAGE, MAX_LINK_LENGTH } from "./html";
import { robotsDecision, robotsUrlOf, SEO_DIRECT_UA } from "./robots";
import type { DirectCheckpoint, DirectInput, LinkEntry, PageEntry } from "./types";

/** 상한(정본 — 설계서 §2.2). */
export const DIRECT_LIMITS = {
  requestTimeoutMs: 5000,
  htmlBytes: 1_000_000,
  robotsBytes: 512 * 1024,
  maxRedirects: 3,
  linksPerPage: LINKS_PER_PAGE,
  linksPerTask: 120,
  concurrency: 4,
  runBudgetMs: 40_000,
  maxUrls: 20,
  maxUrlLength: 1024,
} as const;

type Fetch = typeof fetch;
export interface CollectDeps {
  fetchImpl?: Fetch;
  publicCheck?: (host: string) => Promise<boolean>;
  now?: () => number;
  budgetMs?: number;
}

const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");
/** 확인 대상 — http(s)·진단 호스트(www 유무 무관)·길이 상한·중복 제거·최대 20개. */
export function directTargets(input: DirectInput): string[] {
  const out: string[] = [];
  for (const raw of input.urls) {
    let u: URL;
    try { u = new URL(raw); } catch { continue; }
    if ((u.protocol !== "http:" && u.protocol !== "https:") || u.username || u.password || (u.port && u.port !== "80" && u.port !== "443")) continue;
    if (bare(u.hostname) !== bare(input.host)) continue;
    u.hash = "";
    const s = u.toString();
    if (s.length <= DIRECT_LIMITS.maxUrlLength && !out.includes(s) && out.length < DIRECT_LIMITS.maxUrls) out.push(s);
  }
  return out;
}

const isHtml = (contentType: string | null) => !contentType || /html/i.test(contentType);

/** 동시성 상한 안에서 차례로 실행한다. 마감이 지나면 새 작업을 시작하지 않는다. 작업은 스스로 오류를 삼킨다. */
async function runPool(jobs: (() => Promise<void>)[], limit: number, open: () => boolean) {
  let next = 0;
  const worker = async () => { while (next < jobs.length && open()) await jobs[next++](); };
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, worker));
}

export function emptyCheckpoint(observedAt: string): DirectCheckpoint {
  return { kind: "seo_direct", version: 1, observedAt, userAgent: SEO_DIRECT_UA, runs: 0, robots: [], httpsRedirect: [], pages: [], links: [], done: false };
}

export async function collectDirect(input: DirectInput, prev: DirectCheckpoint | null, deps: CollectDeps = {}): Promise<DirectCheckpoint> {
  const now = deps.now ?? Date.now;
  const deadline = now() + (deps.budgetMs ?? DIRECT_LIMITS.runBudgetMs);
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), Math.max(0, deadline - now()));
  const open = () => now() < deadline && !stop.signal.aborted;
  // 공개 호스트 사전 확인(DNS)은 호스트마다 한 번만 — 연결 순간 검사는 safeFetch 가 요청마다 한다.
  const known = new Map<string, Promise<boolean>>();
  const publicCheck = (h: string) => { if (!known.has(h)) known.set(h, (deps.publicCheck ?? isPublicHost)(h)); return known.get(h)!; };
  const options = (u: string, extra: Partial<SameHostOptions> = {}): SameHostOptions => ({
    host: new URL(u).hostname.toLowerCase(), fetchImpl: deps.fetchImpl, publicCheck, maxRedirects: DIRECT_LIMITS.maxRedirects,
    timeoutMs: DIRECT_LIMITS.requestTimeoutMs, userAgent: SEO_DIRECT_UA, signal: stop.signal, ...extra,
  });
  const cp: DirectCheckpoint = structuredClone(prev ?? emptyCheckpoint(new Date(now()).toISOString()));
  cp.runs += 1;
  const targets = directTargets(input);
  try {
    // 1) robots·페이지·HTTP 첫 응답 — 이전 결과가 없는 것만.
    const jobs: (() => Promise<void>)[] = [];
    const fetchedPages = new Map<string, { entry: PageEntry; links: string[]; skipped: number }>();
    for (const origin of originsOf(targets)) {
      if (cp.robots.some((r) => r.origin === origin)) continue;
      const robotsUrl = `${origin}/robots.txt`;
      jobs.push(async () => {
        const mine = targets.filter((t) => robotsUrlOf(t) === robotsUrl);
        const r = await fetchSameHost(robotsUrl, options(robotsUrl));
        let fetched: Parameters<typeof robotsDecision>[0];
        if (!r.ok) fetched = { httpStatus: r.httpStatus, reason: r.reason, body: null, truncated: false };
        else if (r.response.status >= 200 && r.response.status < 300) {
          try { const body = await readCapped(r.response, DIRECT_LIMITS.robotsBytes); fetched = { httpStatus: r.response.status, reason: null, body: body.text, truncated: body.truncated }; }
          catch {
            if (stop.signal.aborted) return; // 마감으로 끊긴 읽기는 기록하지 않고 다음 점유에서 다시
            fetched = { httpStatus: r.response.status, reason: "read_failed", body: null, truncated: false };
          }
        } else { await r.response.body?.cancel().catch(() => {}); fetched = { httpStatus: r.response.status, reason: null, body: null, truncated: false }; }
        if (fetched.reason === "timeout" && stop.signal.aborted) return; // 마감으로 끊긴 것은 기록하지 않고 다음 점유에서 다시
        const d = robotsDecision(fetched, robotsUrl, mine);
        cp.robots.push({ origin, httpStatus: d.httpStatus, reason: d.reason, basis: d.basis, verdicts: d.verdicts });
      });
    }
    for (const url of targets) {
      if (!cp.pages.some((p) => p.url === url)) jobs.push(async () => {
        const r = await fetchSameHost(url, options(url));
        if (!r.ok) {
          if (r.reason === "timeout" && stop.signal.aborted) return;
          fetchedPages.set(url, { entry: { url, finalUrl: r.finalUrl === url ? null : r.finalUrl.slice(0, 2048), httpStatus: r.httpStatus, reason: r.reason, contentType: null, xRobots: null, html: null }, links: [], skipped: 0 });
          return;
        }
        const res = r.response, contentType = res.headers.get("content-type")?.slice(0, 100) ?? null;
        const entry: PageEntry = { url, finalUrl: r.finalUrl === url ? null : r.finalUrl, httpStatus: res.status, reason: null, contentType, xRobots: res.headers.get("x-robots-tag")?.slice(0, 300) ?? null, html: null };
        let links: string[] = [], skipped = 0;
        if (res.status >= 200 && res.status < 300 && isHtml(contentType)) {
          try {
            const body = await readCapped(res, DIRECT_LIMITS.htmlBytes);
            const ev = body.truncated ? null : extractHtml(body.text, r.finalUrl);
            if (body.truncated) entry.reason = "too_large";
            else if (!ev) entry.reason = "unparseable";
            else {
              entry.html = { metaRobots: ev.metaRobots, headings: ev.headings, jsonLd: ev.jsonLd, microdata: ev.microdata, links: [], unchecked: ev.skippedLinks };
              links = ev.links; skipped = ev.skippedLinks;
            }
          } catch {
            if (stop.signal.aborted) return;
            entry.reason = "read_failed";
          }
        } else {
          await res.body?.cancel().catch(() => {});
          if (res.status >= 200 && res.status < 300) entry.reason = "not_html";
        }
        fetchedPages.set(url, { entry, links, skipped });
      });
      if (!cp.httpsRedirect.some((h) => h.url === url)) jobs.push(async () => {
        const http = new URL(url);
        http.protocol = "http:";
        const r = await fetchSameHost(http.toString(), options(url, { follow: false }));
        if (!r.ok) {
          if (r.reason === "timeout" && stop.signal.aborted) return;
          cp.httpsRedirect.push({ url, httpStatus: r.httpStatus, location: null, reason: r.reason });
          return;
        }
        await r.response.body?.cancel().catch(() => {});
        const location = r.response.headers.get("location");
        cp.httpsRedirect.push({ url, httpStatus: r.response.status, location: location && location.length <= 2048 ? location : null,
          reason: location && location.length > 2048 ? "unparseable" : null });
      });
    }
    await runPool(jobs, DIRECT_LIMITS.concurrency, open);
    // 링크 표 — 페이지 순서(문서 순서)대로 번호를 매긴다. 작업 전체 120개 상한, 넘는 링크는 '확인 안 함'으로 센다.
    for (const url of targets) {
      const got = fetchedPages.get(url);
      if (!got) continue;
      if (got.entry.html) for (const link of got.links) {
        let i = cp.links.findIndex((l) => l.url === link);
        if (i < 0 && cp.links.length < DIRECT_LIMITS.linksPerTask && link.length <= MAX_LINK_LENGTH) { cp.links.push({ url: link, httpStatus: null, reason: null, checked: false }); i = cp.links.length - 1; }
        if (i < 0) got.entry.html.unchecked++;
        else got.entry.html.links.push(i);
      }
      cp.pages.push(got.entry);
    }
    // 2) 내부 링크 — 이미 받은 페이지와 같은 주소면 그 결과를 쓴다(같은 URL 1회 요청).
    const linkJobs: (() => Promise<void>)[] = [];
    for (const link of cp.links) {
      if (link.checked) continue;
      const page = cp.pages.find((p) => p.url === link.url && (p.httpStatus !== null || p.reason));
      if (page) { Object.assign(link, { httpStatus: page.httpStatus, reason: page.reason === "not_html" || page.reason === "too_large" || page.reason === "unparseable" ? null : page.reason, checked: true }); continue; }
      linkJobs.push(async () => {
        const r = await fetchSameHost(link.url, options(link.url));
        if (!r.ok) {
          if (r.reason === "timeout" && stop.signal.aborted) return;
          Object.assign(link, { httpStatus: r.httpStatus, reason: r.reason, checked: true } satisfies Partial<LinkEntry>);
          return;
        }
        await r.response.body?.cancel().catch(() => {});
        Object.assign(link, { httpStatus: r.response.status, reason: null, checked: true });
      });
    }
    await runPool(linkJobs, DIRECT_LIMITS.concurrency, open);
  } finally {
    clearTimeout(timer);
  }
  cp.done = originsOf(targets).every((o) => cp.robots.some((r) => r.origin === o))
    && targets.every((t) => cp.pages.some((p) => p.url === t) && cp.httpsRedirect.some((h) => h.url === t))
    && cp.links.every((l) => l.checked);
  return cp;
}

/** 대상들의 robots 출처(scheme://host[:port]). */
const originsOf = (targets: string[]) =>
  [...new Set(targets.map((t) => robotsUrlOf(t)).filter((r): r is string => !!r).map((r) => r.slice(0, -"/robots.txt".length)))];
