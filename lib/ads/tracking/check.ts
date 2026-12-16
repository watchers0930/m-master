// lib/ads/tracking/check.ts — 랜딩 페이지 HTML 로 전환 추적 설치 상태 판정 (4.5단계, 순수 함수).
// 실측(12-06 vestra.ai.kr): next/script 로 싣는 사이트도 HTML 에 wcslog.js 주소와 공통키 문자열이 함께 들어 있다.
// 상태
//  - installed    : wcslog.js + 설정한 공통키가 보인다(사이트 설치까지만 — 네이버가 실제로 집계하는지는 verify.ts 가 본다)
//  - mismatch     : wcslog.js 는 있는데 다른 공통키만 보인다(다른 계정 키를 심었을 가능성)
//  - script_only  : wcslog.js 는 있는데 공통키를 HTML 에서 못 찾았다(번들 안에서 넣는 경우) — 키 일치는 확인 불가
//  - via_gtm      : wcslog.js 는 없고 구글 태그 관리자가 있다 — 태그 관리자 안에서 설치했을 수 있어 HTML 로는 확인 불가
//  - missing      : 둘 다 없다
//  - unreachable  : 랜딩 페이지를 읽지 못했다(호출부가 정한다)
import type { TrackingVerification } from "@/types/ads";
import { WCS_SCRIPT_HOST } from "./spec";
import { scriptEvidence } from "./script-strings";

export type TrackingStatus = "installed" | "mismatch" | "script_only" | "via_gtm" | "missing" | "unreachable" | "not_configured";
export type TrackingCheck = { status: TrackingStatus; checkedAt: string; url: string | null; foundKeys: string[] };

export const TRACKING_LABEL: Record<TrackingStatus, string> = {
  installed: "사이트에 설치됨 (네이버 집계 미확인)", // 설치(사이트 HTML)는 검증이 아니다 — 검증은 네이버 집계 전환(verify.ts, minteq 설계 §2.2)
  mismatch: "다른 공통키가 설치됨",
  script_only: "스크립트는 있음(공통키는 확인 못 함)",
  via_gtm: "태그 관리자 사용(직접 확인 필요)",
  missing: "페이지 HTML에서 찾지 못함",
  unreachable: "랜딩 페이지를 읽지 못함",
  not_configured: "공통키 미입력",
};

/** 확인 결과를 믿는 기간 — 매일 크론이 도는데 이보다 오래됐으면 크론이 멈췄거나 설치가 바뀌었을 수 있다(codex 4차 MED). */
export const TRACKING_FRESH_DAYS = 3;
/** 설치 확인 + 네이버 집계 검증이 모두 된 상태의 라벨(minteq 설계 §2.2 정본). */
export const TRACKING_VERIFIED_LABEL = "검증됨";
/** installed 인데 집계는 검증됐고 확인 시각만 오래된 경우. */
export const TRACKING_STALE_LABEL = "설치됨(확인이 오래됨 — 다시 확인하세요)";

/**
 * 광고를 켜도 전환을 믿고 볼 수 있는 상태 = 설치됨 + 최근(3일) 확인 + 네이버 집계 검증(verification.state === 'verified').
 * 과거에 저장된 installed JSON 만으로는 믿지 않는다(자동 승격 금지 — 검증 근거가 없으면 false). 나머지는 '제안 전체 켜기'에서 경고만(차단 아님).
 */
export function isTrackingTrusted(
  check: Pick<TrackingCheck, "status" | "checkedAt"> | null | undefined,
  verification: Pick<TrackingVerification, "state"> | null | undefined,
  now: Date = new Date(),
): boolean {
  if (check?.status !== "installed" || verification?.state !== "verified") return false;
  const at = Date.parse(check.checkedAt);
  return Number.isFinite(at) && now.getTime() - at <= TRACKING_FRESH_DAYS * 864e5;
}

/** 상태 한 줄(서버 보고서용 — 화면은 app/(dashboard)/ads/tracking-view.ts 가 같은 규칙으로 문구를 고른다). 확인 기록이 없으면 null. */
export function trackingStatusText(
  check: Pick<TrackingCheck, "status" | "checkedAt"> | null | undefined,
  verification: Pick<TrackingVerification, "state"> | null | undefined,
  now: Date = new Date(),
): string | null {
  if (!check) return null;
  if (isTrackingTrusted(check, verification, now)) return TRACKING_VERIFIED_LABEL;
  if (check.status === "installed" && verification?.state === "verified") return TRACKING_STALE_LABEL;
  return TRACKING_LABEL[check.status];
}

const MAX_KEYS = 5;


/** 문자열 값 안의 공통키 후보 — 숫자가 섞인 s_ 토큰(일반 단어 s_marketing 제외). */
const KEY_IN_STRING = /(?:^|[^A-Za-z0-9_])(s_[A-Za-z0-9]{8,40})(?![A-Za-z0-9_])/g;

/**
 * 판정 근거는 '실행되는 스크립트'뿐이다(script-strings.ts): 태그(src·preload href)와, acorn 으로 읽은 본문의 문자열 값.
 * 주석·설명문(<pre>·<p>)·ld+json·text/plain 의 글자는 근거가 아니다. 실측 12-06: Next.js 사이트는 wcslog.js 를 preload 링크로,
 * 공통키를 RSC 페이로드 문자열('"waId":"s_…"')로 싣는다.
 */
export function classifyTrackingHtml(html: string, wcsKey: string): { status: TrackingStatus; foundKeys: string[] } {
  const evidence = scriptEvidence(html);
  if (!evidence) return { status: "unreachable", foundKeys: [] }; // 태그 속성이 비정상적으로 많은 페이지 — 분석하지 않음(서버 시간 보호)
  const { tags, strings, dataStrings } = evidence;
  const hasScript = tags.some((t) => t.includes(WCS_SCRIPT_HOST)) || strings.some((s) => s.includes(WCS_SCRIPT_HOST));
  const keySet = new Set<string>();
  for (const s of strings.concat(dataStrings)) for (const m of s.matchAll(KEY_IN_STRING)) if (/\d/.test(m[1])) keySet.add(m[1]);
  const all = [...keySet];
  const foundKeys = all.includes(wcsKey) ? [wcsKey, ...all.filter((k) => k !== wcsKey)].slice(0, MAX_KEYS) : all.slice(0, MAX_KEYS);
  if (hasScript && all.includes(wcsKey)) return { status: "installed", foundKeys };
  if (hasScript && all.length > 0) return { status: "mismatch", foundKeys };
  if (hasScript) return { status: "script_only", foundKeys };
  // 태그 관리자 컨테이너(gtm.js)만 — gtag.js(구글 애널리틱스)는 네이버 스크립트를 실을 수 없다(독립 검토 MED).
  if ([...tags, ...strings].some((t) => /googletagmanager\.com\/gtm\.js/.test(t))) return { status: "via_gtm", foundKeys };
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
