import type { Ga4BlockMeta } from '@/types/ga4';
import type { CautionCode, CostPerSignup, StepKey } from '@/types/marketing-performance';
export const CAUTION_TEXT: Record<CautionCode, string> = {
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
export const SOURCES_BEFORE_UTM = 'UTM 도입(2026-12-16) 전의 광고·블로그 유입은 검색이나 기타로 잡혔을 수 있습니다';
export const SOURCES_PARTIAL = '부분 집계입니다. 출처별 합계가 전체와 다를 수 있습니다';
export const ADS_NO_DATA = { not_connected: '연결된 광고 계정 없음', never_served: '광고 시작 전' } as const;

export const STEP_TEXT: Record<StepKey, string> = {
  sessions_to_form_start: '세션 → 가입 폼 시작',
  form_start_to_sign_up: '가입 폼 시작 → 가입',
};

