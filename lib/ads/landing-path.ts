// lib/ads/landing-path.ts — 소재 도착 경로·최종 URL(순수 함수, 서버·스키마 공용).
// 경로만 받고 도메인은 비즈채널 주소(landing.ts readLandingUrl)를 쓴다 → 다른 사이트로 돌리는 입력은 형태상 불가능.
// UTM은 서버가 고정 형식으로 붙인다(12-16 진단: 광고 클릭이 GA4에 naver/cpc로 잡히지 않음).
export const LANDING_PATH_MAX = 200;
/** /로 시작, 경로 문자만(쿼리·조각·..·// 금지). */
export const LANDING_PATH_RE = /^(?!\/\/)(?!.*\/\.\.?(?:\/|$))\/[A-Za-z0-9\-._~/%]*$/;

export const UTM = { source: "naver", medium: "cpc", campaign: "minteq" } as const;

/** 비즈채널 주소 + 경로 + UTM. path 없으면 기존처럼 비즈채널 주소 그대로(UTM도 붙이지 않는다 — 기존 소재와 같은 동작). */
export function finalUrl(channelUrl: string, path: string | undefined, utmContent: string): string {
  if (!path) return channelUrl;
  if (!LANDING_PATH_RE.test(path) || path.length > LANDING_PATH_MAX) throw new Error("invalid_landing_path");
  const base = new URL(channelUrl);
  const url = new URL(path, base.origin);
  if (url.origin !== base.origin) throw new Error("invalid_landing_path");
  url.searchParams.set("utm_source", UTM.source);
  url.searchParams.set("utm_medium", UTM.medium);
  url.searchParams.set("utm_campaign", UTM.campaign);
  url.searchParams.set("utm_content", utmContent);
  return url.toString();
}
