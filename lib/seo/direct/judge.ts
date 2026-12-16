// lib/seo/direct/judge.ts — 직접 확인 체크포인트를 항목 6개의 판정으로 바꾼다(순수 함수, I/O 없음). 판정 규칙 정본은 설계서 §2.2 표.
// - 확인하지 못한 것은 성공으로 추정하지 않는다(unknown + 사유). 진단이 끝났는데 남은 대상은 사유 deadline.
// - URL별 판정을 checks.ts summarize 로 모아 항목 상태·계수를 만든다(공급자 판정과 같은 집계).
import type { CheckObservation, CheckStatus, DirectReason } from "@/types/seo";
import type { Page } from "../adapters/types";
import { CHECK_DEFINITIONS, summarize } from "../checks";
import { hasNoindex, LINKS_PER_PAGE, xRobotsScopes } from "./html";
import { robotsUrlOf } from "./robots";
import { DIRECT_REASONS, type DirectCheckpoint, type PageEntry } from "./types";

export const DIRECT_KEYS = ["robots_allowed", "https_redirect", "indexability", "heading_structure", "internal_links", "structured_data"] as const;
export type DirectKey = (typeof DIRECT_KEYS)[number];
export const STRUCTURED_DATA_NOTE = "JSON 구문 검사이며 스키마 의미·검색엔진 적합성 검증이 아닙니다.";
export const ROBOTS_NOTE = "robots 허용은 색인 보장이 아닙니다.";
// 저장 형태의 사유 목록이 공용 타입과 어긋나면 컴파일 오류가 나게 한다.
const _reasons: readonly DirectReason[] = DIRECT_REASONS;
void _reasons;

type Detail = Record<string, string | number | boolean | null>;
export interface DirectOutcome { url: string; status: CheckStatus; reason: DirectReason | null; httpStatus: number | null; detail: Detail }
export interface DirectJudgement {
  key: DirectKey;
  status: CheckStatus;
  factor: number | null;
  evaluatedSamples: number;
  failedSamples: number;
  unknownSamples: number;
  affectedUrls: string[];
  detail: string;
  observation: CheckObservation;
  sample?: { checked: number; failed: number; unknown: number; limit: number };
  note?: string;
}
export interface JudgeContext {
  /** 확인 대상 URL(collect.directTargets). */
  targets: string[];
  /** 진단이 종료 조건에 도달했는가 — 남은 대상의 사유가 deadline 이 된다. */
  final: boolean;
  /** 같은 진단의 공급자 페이지(microdata 오류 근거). */
  providerPages: Page[];
}

const unknown = (url: string, reason: DirectReason | null, httpStatus: number | null = null, detail: Detail = {}): DirectOutcome =>
  ({ url, status: "unknown", reason, httpStatus, detail });
const ok2xx = (s: number | null) => s !== null && s >= 200 && s < 300;

/** 페이지 응답이 HTML 근거로 쓸 수 없을 때의 사유. */
function pageGap(p: PageEntry): DirectReason {
  if (p.reason) return p.reason;
  if (p.httpStatus !== null && p.httpStatus >= 500) return "http_5xx";
  if (!ok2xx(p.httpStatus)) return "read_failed";
  return "not_html";
}

function robotsOutcome(cp: DirectCheckpoint, url: string, missing: DirectReason): DirectOutcome {
  const origin = robotsUrlOf(url)?.slice(0, -"/robots.txt".length);
  const entry = cp.robots.find((r) => r.origin === origin);
  const verdict = entry?.verdicts.find((v) => v.url === url);
  if (!entry || !verdict) return unknown(url, missing);
  const detail: Detail = { basis: entry.basis, line: verdict.line };
  if (verdict.allowed === null) return unknown(url, entry.reason ?? "unparseable", entry.httpStatus, detail);
  return { url, status: verdict.allowed ? "pass" : "fail", reason: null, httpStatus: entry.httpStatus, detail };
}

function httpsOutcome(cp: DirectCheckpoint, url: string, missing: DirectReason): DirectOutcome {
  const e = cp.httpsRedirect.find((h) => h.url === url);
  if (!e) return unknown(url, missing);
  if (e.reason) return unknown(url, e.reason, e.httpStatus);
  const s = e.httpStatus;
  if (s === null) return unknown(url, "read_failed");
  if (s >= 500) return unknown(url, "http_5xx", s);
  if (s >= 200 && s < 300) return { url, status: "fail", reason: null, httpStatus: s, detail: { servedOverHttp: true } };
  if (s >= 400) return { url, status: "fail", reason: null, httpStatus: s, detail: { servedOverHttp: false } };
  if (s < 300 || !e.location) return unknown(url, "unparseable", s);
  const target = new URL(url), http = new URL(url);
  http.protocol = "http:";
  let loc: URL;
  try { loc = new URL(e.location, http); } catch { return unknown(url, "unparseable", s); }
  if (loc.hostname.toLowerCase() !== target.hostname.toLowerCase()) return unknown(url, "cross_host_redirect", s, { location: loc.toString().slice(0, 300) });
  const toHttps = loc.protocol === "https:" && (!loc.port || loc.port === "443");
  const preserved = loc.pathname === target.pathname && loc.search === target.search;
  const detail: Detail = { location: loc.toString().slice(0, 300), toHttps, preserved };
  return { url, status: toHttps && preserved && (s === 301 || s === 308) ? "pass" : "warning", reason: null, httpStatus: s, detail };
}

function indexOutcome(p: PageEntry | undefined, url: string, missing: DirectReason): DirectOutcome {
  if (!p) return unknown(url, missing);
  const header = xRobotsScopes(p.xRobots);
  const headerNoindex = ok2xx(p.httpStatus) && hasNoindex(header.ours);
  // 유효한 noindex 는 어느 한쪽만 있어도 fail(HTML 이 아니어도 헤더 근거로 판정한다).
  if (headerNoindex || (p.html && hasNoindex(p.html.metaRobots)))
    return { url, status: "fail", reason: null, httpStatus: p.httpStatus, detail: { header: headerNoindex, meta: !!p.html && hasNoindex(p.html.metaRobots), otherUaDirectives: header.others } };
  if (!p.html || !ok2xx(p.httpStatus)) return unknown(url, pageGap(p), p.httpStatus);
  return { url, status: "pass", reason: null, httpStatus: p.httpStatus, detail: { otherUaDirectives: header.others } };
}

function headingOutcome(p: PageEntry | undefined, url: string, missing: DirectReason): DirectOutcome {
  if (!p) return unknown(url, missing);
  if (!p.html || !ok2xx(p.httpStatus)) return unknown(url, pageGap(p), p.httpStatus);
  const h = p.html.headings;
  for (let i = 1; i < h.length; i++)
    if (h[i] > h[i - 1] + 1) return { url, status: "warning", reason: null, httpStatus: p.httpStatus, detail: { from: h[i - 1], to: h[i], index: i } };
  return { url, status: "pass", reason: null, httpStatus: p.httpStatus, detail: { headings: h.length } };
}

function structuredOutcome(p: PageEntry | undefined, url: string, missing: DirectReason, provider: Page[]): DirectOutcome {
  if (!p) return unknown(url, missing);
  if (!p.html || !ok2xx(p.httpStatus)) return unknown(url, pageGap(p), p.httpStatus);
  const vendor = provider.find((v) => v.url === url || v.url === p.finalUrl)?.checks;
  const { blocks, errors } = p.html.jsonLd;
  const microdata = p.html.microdata || vendor?.has_micromarkup === true;
  const detail: Detail = { jsonLdBlocks: blocks, jsonLdErrors: errors, microdata, microdataErrors: microdata ? (vendor?.has_micromarkup_errors ?? null) : null };
  const base = { url, reason: null, httpStatus: p.httpStatus, detail };
  if (errors > 0 || (microdata && vendor?.has_micromarkup_errors === true)) return { ...base, status: "fail" };
  if (!blocks && !microdata) return { ...base, status: "not_applicable" };
  // microdata 의 오류 여부는 공급자 근거로만 안다 — 근거가 없으면 확인되지 않은 형식이 남는다.
  if (microdata && vendor?.has_micromarkup_errors !== false) return { ...base, status: "unknown", reason: "partial" };
  return { ...base, status: "pass" };
}

/** 페이지 하나의 내부 링크 판정과 링크 단위 집계. 표본 상한을 넘은 링크는 '미확인'이 아니라 표본 밖이다. */
function linksOutcome(cp: DirectCheckpoint, p: PageEntry | undefined, url: string, missing: DirectReason) {
  if (!p) return { outcome: unknown(url, missing), broken: [] as string[], checked: 0, unknownLinks: 0 };
  if (!p.html || !ok2xx(p.httpStatus)) return { outcome: unknown(url, pageGap(p), p.httpStatus), broken: [], checked: 0, unknownLinks: 0 };
  const links = p.html.links.map((i) => cp.links[i]).filter(Boolean);
  const broken = links.filter((l) => l.checked && l.httpStatus !== null && l.httpStatus >= 400).map((l) => l.url);
  const good = links.filter((l) => l.checked && ok2xx(l.httpStatus)).length;
  const unknownLinks = links.length - broken.length - good;
  const detail: Detail = { links: links.length, broken: broken.length, unknown: unknownLinks, outsideSample: p.html.unchecked };
  const status: CheckStatus = !links.length ? "not_applicable" : broken.length ? "fail" : unknownLinks ? "unknown" : "pass";
  const firstUnknown = links.find((l) => !l.checked || !(ok2xx(l.httpStatus) || (l.httpStatus ?? 0) >= 400));
  const reason: DirectReason | null = status !== "unknown" ? null : firstUnknown?.checked ? (firstUnknown.reason ?? "unparseable") : (missing === "deadline" ? "deadline" : "not_checked");
  return { outcome: { url, status, reason, httpStatus: p.httpStatus, detail }, broken, checked: good + broken.length, unknownLinks };
}

const bounded = (detail: Detail): Detail =>
  Object.fromEntries(Object.entries(detail).slice(0, 12).map(([k, v]) => [k, typeof v === "string" ? v.slice(0, 300) : v]));

function judgement(key: DirectKey, outcomes: DirectOutcome[], observedAt: string | null, override?: { status: CheckStatus; affected?: string[] }): DirectJudgement {
  const s = summarize(outcomes);
  const status = override?.status ?? s.status;
  const factor = status === "unknown" || status === "not_applicable" ? null : s.factor;
  const rep = outcomes.find((o) => o.status === status) ?? outcomes[0];
  const label = CHECK_DEFINITIONS.find(([k]) => k === key)?.[1] ?? key;
  return {
    key, status, factor,
    evaluatedSamples: s.evaluated.length, failedSamples: s.failed.length, unknownSamples: s.unknown,
    affectedUrls: (override?.affected ?? s.failed.map((o) => o.url)).slice(0, 20),
    detail: status === "unknown" ? "직접 확인 근거가 부족해 판정할 수 없습니다."
      : status === "not_applicable" ? `${label}: 직접 확인 결과 해당 대상이 없습니다.`
      : `직접 확인 표본 ${s.evaluated.length}개 기준`,
    observation: { source: "direct", status, url: rep?.url ?? null, observedAt, httpStatus: rep?.httpStatus ?? null,
      reason: status === "unknown" ? (rep?.reason ?? "not_checked") : (rep?.reason ?? null), detail: bounded(rep?.detail ?? {}) },
  };
}

/** 체크포인트가 없으면(아직 실행 전·실패) 빈 체크포인트로 보고 모든 대상을 미확인으로 둔다. */
export function judgeDirect(cp: DirectCheckpoint | null, ctx: JudgeContext): DirectJudgement[] {
  const missing: DirectReason = ctx.final ? "deadline" : "not_checked";
  const c: DirectCheckpoint = cp ?? { kind: "seo_direct", version: 1, observedAt: new Date(0).toISOString(), userAgent: "", runs: 0, robots: [], httpsRedirect: [], pages: [], links: [], done: false };
  const at = cp ? c.observedAt : null;
  const pageOf = (url: string) => c.pages.find((p) => p.url === url);
  const urls = ctx.targets.length ? ctx.targets : [""];
  const link = urls.map((u) => linksOutcome(c, pageOf(u), u, missing));
  const linkOutcomes = link.map((l) => l.outcome);
  const anyFail = linkOutcomes.some((o) => o.status === "fail");
  // 링크 단위 규칙: 확인된 실패가 없는데 일부 링크가 미확인이면 항목도 미확인(HTML 을 읽은 페이지 기준).
  const partial = !anyFail && link.some((l) => l.unknownLinks > 0);
  const result = [
    judgement("robots_allowed", urls.map((u) => robotsOutcome(c, u, missing)), at),
    judgement("https_redirect", urls.map((u) => httpsOutcome(c, u, missing)), at),
    judgement("indexability", urls.map((u) => indexOutcome(pageOf(u), u, missing)), at),
    judgement("heading_structure", urls.map((u) => headingOutcome(pageOf(u), u, missing)), at),
    judgement("internal_links", linkOutcomes, at, { status: partial ? "unknown" : summarize(linkOutcomes).status, affected: link.flatMap((l) => l.broken) }),
    judgement("structured_data", urls.map((u) => structuredOutcome(pageOf(u), u, missing, ctx.providerPages)), at),
  ];
  const links = result[4];
  links.sample = { checked: link.reduce((n, l) => n + l.checked, 0), failed: link.reduce((n, l) => n + l.broken.length, 0),
    unknown: link.reduce((n, l) => n + l.unknownLinks, 0), limit: LINKS_PER_PAGE };
  result[0].note = ROBOTS_NOTE;
  result[5].note = STRUCTURED_DATA_NOTE;
  return result;
}
