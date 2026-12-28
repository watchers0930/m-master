// lib/utm.ts — 유입 표시(UTM) 붙이기 단일 모듈(순수 함수). 광고 소재 최종 URL(lib/ads/landing-path.ts)과
// 블로그 게시용 HTML의 자사 링크(lib/publish/blog-html.ts)가 함께 쓴다(12-16: 광고·블로그 유입이 GA4에서 구분되지 않던 공통 원인).
export const BLOG_UTM = { source: 'naver_blog', medium: 'content', campaign: 'minteq' } as const;
export const UTM_INTRODUCED_ON = '2026-12-16';

export type Utm = { source: string; medium: string; campaign: string; content?: string };

/** url에 UTM을 붙인다. 이미 utm_ 매개변수가 있으면 그대로 둔다(사람이 정한 표시를 덮지 않는다). 순서: source·medium·campaign·content. */
export function withUtm(url: string, utm: Utm): string {
  const u = new URL(url);
  if ([...u.searchParams.keys()].some((k) => k.toLowerCase().startsWith("utm_"))) return u.toString();
  u.searchParams.set("utm_source", utm.source);
  u.searchParams.set("utm_medium", utm.medium);
  u.searchParams.set("utm_campaign", utm.campaign);
  if (utm.content) u.searchParams.set("utm_content", utm.content);
  return u.toString();
}

const bareHost = (host: string) => host.toLowerCase().replace(/^www\./, "");

/** 자사 도메인(www 동일 취급) 링크에만 UTM을 붙이는 변환기. 다른 도메인·파싱 불가 주소는 그대로. */
export function siteLinkTagger(siteUrl: string | null, utm: Utm): (href: string) => string {
  if (!siteUrl) return (href) => href;
  const host = bareHost(new URL(siteUrl).hostname);
  return (href) => {
    try { return bareHost(new URL(href).hostname) === host ? withUtm(href, utm) : href; } catch { return href; }
  };
}
