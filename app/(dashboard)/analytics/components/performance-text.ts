// 마케팅 성과 화면의 표시 형식과 한글 문구(순수). 계산·판정은 서버가 하고 여기서는 값을 글자로만 바꾼다.
import type { Ga4BlockMeta } from '@/types/ga4';
import type { ActivityItem, CautionCode, CostPerSignup, DateRange, PerformanceDays, StepKey } from '@/types/marketing-performance';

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

const CAUTION_TEXT: Record<CautionCode, string> = {
  ga4_thresholded: '방문자가 적은 항목은 GA4가 숨겼을 수 있습니다',
  ga4_time_zone_differs: 'GA4 속성 시간대가 한국 시간이 아니어서 날짜 경계가 다를 수 있습니다',
  ga4_time_zone_unknown: 'GA4 속성 시간대를 확인하지 못해 날짜 경계가 다를 수 있습니다',
  ga4_recent_days_may_change: '최근 2일 수치는 GA4 처리 중이라 바뀔 수 있습니다',
  ga4_measurement_started_in_window: 'GA4 측정이 비교 기간 도중에 시작되어 전 기간과 비교할 수 없습니다',
  sign_up_first_seen_in_window: '가입 이벤트가 비교 기간 안에서 처음 잡혔습니다. 가입 증가가 측정을 시작한 효과일 수 있습니다',
};

export function cautionText(code: CautionCode, first: { measured: string | null; signUp: string | null }): string {
  if (code === 'ga4_measurement_started_in_window' && first.measured) return `${CAUTION_TEXT[code]}(첫 측정일 ${first.measured})`;
  if (code === 'sign_up_first_seen_in_window' && first.signUp) return `${CAUTION_TEXT[code]}(첫 가입 이벤트 ${first.signUp})`;
  return CAUTION_TEXT[code] ?? code;
}

/** GA4 블록 품질 정보 → 안내 문구. 판정 주의와 같은 뜻이면 같은 문구를 써서 중복을 없앨 수 있게 한다 */
export function ga4Notes(meta: Ga4BlockMeta | undefined): string[] {
  if (!meta) return [];
  const notes: string[] = [];
  if (meta.time_zone === null) notes.push(CAUTION_TEXT.ga4_time_zone_unknown);
  else if (meta.time_zone !== 'Asia/Seoul') notes.push(CAUTION_TEXT.ga4_time_zone_differs);
  if (meta.quality.thresholded) notes.push(CAUTION_TEXT.ga4_thresholded);
  if (meta.quality.sampled) notes.push('GA4가 일부 표본으로 추정한 값입니다');
  if (meta.quality.truncated_rows) notes.push('행이 많아 일부가 빠졌습니다');
  if (meta.quality.data_loss_from_other_row) notes.push('GA4가 일부 항목을 (other)로 묶었습니다');
  if (meta.completeness === 'partial' && notes.length === 0) notes.push('일부만 집계된 값입니다');
  return notes;
}

export const COST_UNAVAILABLE: Record<Extract<CostPerSignup, { state: 'unavailable' }>['reason'], string> = {
  zero_signup: '계산 불가 · 가입 0건',
  ga4_incomplete: '계산 불가 · GA4 가입 데이터 확인 필요',
  ads_incomplete: '계산 불가 · 광고 성과 수집 확인 필요',
  ads_no_data: '계산 불가 · 광고 데이터 없음',
};
export const COST_BASIS = 'VAT 별도 · 전체 가입 기준 참고값(광고로 들어온 가입만의 비용 아님)';

export const ADS_NO_DATA = { not_connected: '연결된 광고 계정 없음', never_served: '광고 시작 전' } as const;
export const VISIBILITY_NO_DATA = { no_domain: '도메인 없음', no_samples: '측정 없음' } as const;

export const STEP_TEXT: Record<StepKey, string> = {
  sessions_to_form_start: '세션 → 가입 폼 시작',
  form_start_to_sign_up: '가입 폼 시작 → 가입',
};

export const KIND_TEXT: Record<ActivityItem['kind'], string> = {
  blog: '블로그', press: '보도자료', ad: '광고', other: '기타',
  cafe: '카페', instagram: '인스타그램', facebook: '페이스북',
};
