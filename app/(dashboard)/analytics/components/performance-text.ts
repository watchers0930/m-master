// 마케팅 성과 화면의 표시 형식과 한글 문구(순수). 계산·판정은 서버가 하고 여기서는 값을 글자로만 바꾼다.
import type { ActivityItem, DateRange, PerformanceDays } from '@/types/marketing-performance';

export const NOT_AVAILABLE = '—';

export const num = (n: number) => n.toLocaleString('ko-KR');
export const signed = (n: number) => (n > 0 ? `+${num(n)}` : num(n));
/** 0.123 → '12.3%'. null은 0%가 아니라 '—' */
export const percent = (rate: number | null) => (rate === null ? NOT_AVAILABLE : `${(rate * 100).toFixed(1)}%`);
export const signedPercent = (rate: number) => `${rate > 0 ? '+' : ''}${(rate * 100).toFixed(1)}%`;

/** '2026-12-05' → '12-05' */
export const shortDate = (ymd: string) => ymd.slice(5);
export const rangeText = (r: DateRange) => `${r.from} ~ ${r.to}`;

const KST_STAMP = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});
/** ISO 시각 → KST 'MM-DD HH:mm'. 해석할 수 없으면 '—' */
export function kstStamp(iso: string | null): string {
  if (!iso) return NOT_AVAILABLE;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? NOT_AVAILABLE : KST_STAMP.format(d).slice(5);
}
/** KST 오늘(YYYY-MM-DD) — 등록 날짜 입력의 기본값·상한. 최종 검증은 서버가 한다 */
export const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
/**
 * 활동 목록의 기간(어제까지 days일 + 오늘). 목록 조회와 무관하게 등록 결과를 안내할 때만 쓴다.
 * 서버 규칙(lib/marketing-performance의 performancePeriod·listActivities)과 같아야 한다 — 그 모듈은 DB 코드를 끌고 와서 브라우저에서 못 쓴다.
 */
export function activityRange(days: PerformanceDays): DateRange {
  const to = kstToday();
  return { from: new Date(Date.parse(`${to}T00:00:00Z`) - days * 86400_000).toISOString().slice(0, 10), to };
}

/** 활동 수를 얼마나 믿을 수 있나: 전부 받음 / 많아서 잘림 / 아직 모름(로딩·실패) */
export type ActivityCoverage = 'complete' | 'truncated' | 'unknown';
/** 잘렸으면 있는 날은 '최소 N건', 없는 날은 0건이 아니라 '확인 불가' */
export function activityCountText(count: number | undefined, coverage: ActivityCoverage): string {
  if (coverage === 'complete') return `${num(count ?? 0)}건`;
  return coverage === 'truncated' && count ? `최소 ${num(count)}건` : '확인 불가';
}





export const VISIBILITY_NO_DATA = { no_domain: '도메인 없음', no_samples: '측정 없음' } as const;


export const KIND_TEXT: Record<ActivityItem['kind'], string> = {
  blog: '블로그', press: '보도자료', ad: '광고', other: '기타',
  cafe: '카페', instagram: '인스타그램', facebook: '페이스북',
};

// 가입 판정·비용·단계 문구의 단일 출처는 lib/marketing-performance/text.ts — 화면은 재노출만 한다(컨설팅과 같은 문구)
export { cautionText, ga4Notes, COST_UNAVAILABLE, COST_BASIS, ADS_NO_DATA, STEP_TEXT } from '@/lib/marketing-performance/text';
