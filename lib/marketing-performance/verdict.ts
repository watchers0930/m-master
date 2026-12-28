import type { AdsSummary, CautionCode, CostPerSignup, DataBlock, Ga4Totals, SignupComparison, Verdict, VerdictCode } from '@/types/marketing-performance';
import type { Ga4Block } from '@/types/ga4';

const sentences: Record<VerdictCode, string> = {
  data_incomplete: '판단 보류 — 데이터 연결·수집 상태 확인',
  zero_signup_more_sessions: '가입 단계 점검', zero_signup: '유입과 가입 계측 점검',
  signup_up: '가입 증가 — 유입 출처 확인', signup_down: '가입 감소 — 가입 단계 점검',
  signup_flat_sessions_down: '가입 유지 — 유입 감소 점검', signup_flat: '가입 유지 — 추이 관찰',
};
export function verdict(block: Ga4Block<Ga4Totals>, previousFrom: string, currentTo: string): Verdict {
  if (block.state !== 'ok') return { code: 'data_incomplete', sentence: sentences.data_incomplete, basis: null, cautions: [] };
  const { current, previous, current_complete, previous_complete, first_measured_on, sign_up_first_seen_on } = block.data;
  const cautions: CautionCode[] = ['ga4_recent_days_may_change'];
  if (block.meta?.quality.thresholded) cautions.push('ga4_thresholded');
  if (!block.meta?.time_zone) cautions.push('ga4_time_zone_unknown');
  else if (block.meta.time_zone !== 'Asia/Seoul') cautions.push('ga4_time_zone_differs');
  if (first_measured_on && first_measured_on > previousFrom) cautions.push('ga4_measurement_started_in_window');
  if (sign_up_first_seen_on && sign_up_first_seen_on >= previousFrom && sign_up_first_seen_on <= currentTo) cautions.push('sign_up_first_seen_in_window');
  let code: VerdictCode;
  if (!current_complete || !previous_complete) code = 'data_incomplete';
  else if (!current.sign_up) code = current.sessions > previous.sessions ? 'zero_signup_more_sessions' : 'zero_signup';
  else if (current.sign_up > previous.sign_up) code = 'signup_up';
  else if (current.sign_up < previous.sign_up) code = 'signup_down';
  else code = current.sessions < previous.sessions ? 'signup_flat_sessions_down' : 'signup_flat';
  return { code, sentence: sentences[code], basis: { current, previous }, cautions };
}
export function signupComparison(data: Ga4Totals): SignupComparison | null {
  if (!data.current_complete || !data.previous_complete) return null;
  const current = data.current.sign_up, previous = data.previous.sign_up, difference = current - previous;
  return { current, previous, difference, change_rate: previous ? difference / previous : null, current_share: current + previous ? current / (current + previous) : null };
}
export function costPerSignup(ga4: Ga4Block<Ga4Totals>, ads: DataBlock<AdsSummary, 'not_connected' | 'never_served'>): CostPerSignup {
  if (ga4.state !== 'ok' || !ga4.data.current_complete) return { state: 'unavailable', reason: 'ga4_incomplete' };
  if (!ga4.data.current.sign_up) return { state: 'unavailable', reason: 'zero_signup' };
  if (ads.state === 'no_data') return { state: 'unavailable', reason: 'ads_no_data' };
  if (ads.state === 'error' || !ads.data.coverage.complete) return { state: 'unavailable', reason: 'ads_incomplete' };
  return { state: 'ok', krw: Math.round(ads.data.cost_krw / ga4.data.current.sign_up) };
}
