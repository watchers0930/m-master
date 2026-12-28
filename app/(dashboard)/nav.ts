// app/(dashboard)/nav.ts — 대시보드 화면 이름의 단일 출처(사이드바 메뉴 글자 + 상단바 제목).
// - 2026-12-21: 메뉴(Sidebar)와 제목표(Topbar)를 따로 두어 6개 화면(SEO 진단·컨설팅 등) 상단바가 '대시보드'로 나왔다.
//   사이드바 링크는 NavItem(href: NavHref)으로만 만들어, 이 표에 없는 주소를 메뉴에 넣으면 타입 오류가 난다.
// - title: 상단바 제목이 메뉴 글자와 다를 때만(기존 표시 유지). 메뉴에 없는 하위 화면도 여기 둔다(실행 보드 등).

export const NAV = {
  '/home': { label: '대시보드' },
  '/content/create': { label: '콘텐츠 생성' },
  '/content/manage': { label: '콘텐츠 관리' },
  '/seo-audit': { label: 'SEO 진단' },
  '/visibility': { label: 'AI 가시성' },
  '/consulting': { label: '마케팅 컨설팅' },
  '/consulting/board': { label: '실행 보드' },
  '/analytics': { label: '마케팅 성과' },
  '/visitors': { label: '방문자 분석' },
  '/ads': { label: '검색광고', title: '네이버 검색광고' },
  '/ads/proposals': { label: '광고 제안' },
  '/ads/accounts': { label: '광고 계정' },
  '/rag': { label: 'RAG 문서 DB', title: 'RAG 지식베이스' },
  '/channels': { label: '채널 연동' },
  '/settings': { label: '설정' },
  '/ab-test': { label: 'A/B 테스트' },
  '/editor': { label: '문서 편집기' },
  '/planner': { label: '월간 일정' },
  '/billing': { label: '과금/플랜' },
  '/scheduler': { label: '스케줄러' },
} as const satisfies Record<string, { label: string; title?: string }>;

export type NavHref = keyof typeof NAV;

const FALLBACK_TITLE = 'MINTEQ';

/** 상단바 제목: 경로 단위로 가장 길게 일치하는 항목(/ads/proposals/abc → 광고 제안). 표에 없으면 중립 제목(엉뚱한 '대시보드' 금지). */
export function pageTitle(pathname: string): string {
  let best: NavHref | null = null;
  for (const href of Object.keys(NAV) as NavHref[]) {
    if ((pathname === href || pathname.startsWith(`${href}/`)) && (!best || href.length > best.length)) best = href;
  }
  if (!best) return FALLBACK_TITLE;
  const entry: { label: string; title?: string } = NAV[best];
  return entry.title ?? entry.label;
}
