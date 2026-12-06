// lib/ads/tracking/check.ts — 랜딩 페이지 HTML 로 전환 추적 설치 상태 판정 (4.5단계, 순수 함수).
// 실측(12-06 vestra.ai.kr): next/script 로 싣는 사이트도 HTML 에 wcslog.js 주소와 공통키 문자열이 함께 들어 있다.
// 상태
//  - installed    : wcslog.js + 설정한 공통키가 보인다
//  - mismatch     : wcslog.js 는 있는데 다른 공통키만 보인다(다른 계정 키를 심었을 가능성)
//  - script_only  : wcslog.js 는 있는데 공통키를 HTML 에서 못 찾았다(번들 안에서 넣는 경우) — 키 일치는 확인 불가
//  - via_gtm      : wcslog.js 는 없고 구글 태그 관리자가 있다 — 태그 관리자 안에서 설치했을 수 있어 HTML 로는 확인 불가
//  - missing      : 둘 다 없다
//  - unreachable  : 랜딩 페이지를 읽지 못했다(호출부가 정한다)
import { WCS_SCRIPT_HOST } from "./spec";

export type TrackingStatus = "installed" | "mismatch" | "script_only" | "via_gtm" | "missing" | "unreachable" | "not_configured";
export type TrackingCheck = { status: TrackingStatus; checkedAt: string; url: string | null; foundKeys: string[] };

export const TRACKING_LABEL: Record<TrackingStatus, string> = {
  installed: "설치됨",
  mismatch: "다른 공통키가 설치됨",
  script_only: "스크립트는 있음(공통키는 확인 못 함)",
  via_gtm: "태그 관리자 사용(직접 확인 필요)",
  missing: "페이지 HTML에서 찾지 못함",
  unreachable: "랜딩 페이지를 읽지 못함",
  not_configured: "공통키 미입력",
};

/** 확인 결과를 믿는 기간 — 매일 크론이 도는데 이보다 오래됐으면 크론이 멈췄거나 설치가 바뀌었을 수 있다(codex 4차 MED). */
export const TRACKING_FRESH_DAYS = 3;
/** 광고를 켜도 전환을 믿고 볼 수 있는 상태(설치됨 + 최근 확인). 나머지는 '제안 전체 켜기'에서 경고만(차단 아님). */
export function isTrackingTrusted(check: Pick<TrackingCheck, "status" | "checkedAt"> | null | undefined, now: Date = new Date()): boolean {
  if (check?.status !== "installed") return false;
  const at = Date.parse(check.checkedAt);
  return Number.isFinite(at) && now.getTime() - at <= TRACKING_FRESH_DAYS * 864e5;
}

const MAX_KEYS = 5;

/** 실행되지 않는 HTML 주석은 빼고 본다 — 주석·설명에만 있는 스크립트 주소·키로 '설치됨'이 되던 오탐(codex 4차 MED). */
const stripComments = (html: string) => html.replace(/<!--[\s\S]*?-->/g, " ");

/**
 * 실행되는 곳만: <script> 태그(속성·본문)와 스크립트 미리 받기(<link rel="preload" as="script">).
 * 설명문(<pre>·<p>)에 적힌 설치 예시는 보지 않는다(codex 5차 MED). 실측 12-06: Next.js(next/script) 사이트는 wcslog.js 를
 * <link rel="preload" … as="script"> 로 싣고 런타임에 실행한다 — 이것을 빼면 운영 베스트라가 '태그 관리자'로 잘못 나온다.
 */
/** 스크립트 본문의 JS 주석을 지운다 — 주석 속 설치 예시·옛 키가 '설치됨'이 되던 오탐(codex 배포 후 MED). 'https://' 처럼 콜론 뒤 // 는 남긴다. */
export function stripJsComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:\\"'`\w])\/\/[^\n]*/g, "$1");
}

function scriptParts(html: string): string {
  const scripts = [...html.matchAll(/(<script\b[^>]*>)([\s\S]*?)(<\/script\s*>)/gi)].map((m) => m[1] + stripJsComments(m[2]) + m[3]);
  const preloads = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).filter((t) => /\bas=["']?script\b/i.test(t));
  return [...scripts, ...preloads].join("\n");
}

export function classifyTrackingHtml(html: string, wcsKey: string): { status: TrackingStatus; foundKeys: string[] } {
  const live = scriptParts(stripComments(html));
  const hasScript = live.includes(WCS_SCRIPT_HOST);
  // 숫자가 섞인, 따옴표로 둘러싼 s_ 토큰만 공통키 후보(코드·JSON 안의 문자열 값). 판정은 전체 목록으로 하고, 저장 목록만 자른다.
  const all = [...new Set([...live.matchAll(/["'`\\](s_[A-Za-z0-9]{8,40})\\*["'`]/g)].map((m) => m[1]))].filter((k) => /\d/.test(k));
  const foundKeys = all.includes(wcsKey) ? [wcsKey, ...all.filter((k) => k !== wcsKey)].slice(0, MAX_KEYS) : all.slice(0, MAX_KEYS);
  if (hasScript && all.includes(wcsKey)) return { status: "installed", foundKeys };
  if (hasScript && all.length > 0) return { status: "mismatch", foundKeys };
  if (hasScript) return { status: "script_only", foundKeys };
  // 태그 관리자 컨테이너(gtm.js)만 — gtag.js(구글 애널리틱스)는 네이버 스크립트를 실을 수 없다(독립 검토 MED).
  if (/googletagmanager\.com\/gtm\.js/.test(live)) return { status: "via_gtm", foundKeys };
  return { status: "missing", foundKeys };
}

/** DB jsonb → 화면·판정용. 형태가 어긋나면 null(확인 기록 없음으로 본다). */
export function readTrackingCheck(raw: unknown): TrackingCheck | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.status !== "string" || !(r.status in TRACKING_LABEL) || typeof r.checkedAt !== "string") return null;
  return {
    status: r.status as TrackingStatus,
    checkedAt: r.checkedAt,
    url: typeof r.url === "string" ? r.url : null,
    foundKeys: Array.isArray(r.foundKeys) ? r.foundKeys.filter((k): k is string => typeof k === "string").slice(0, MAX_KEYS) : [],
  };
}
