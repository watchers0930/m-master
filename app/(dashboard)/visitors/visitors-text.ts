// 방문자 분석 화면의 표시 형식과 한글 문구(순수). 집계·증감 계산은 서버가 하고 여기서는 값을 글자로만 바꾼다.
import type { Compared, ReachState, VisitorScopeInfo, VisitorSummary } from '@/types/visitors';
import { cautionText, NOT_AVAILABLE, num, rangeText, signedPercent } from '../analytics/components/performance-text';

export { NOT_AVAILABLE, num, percent, rangeText } from '../analytics/components/performance-text';

export const NO_RECORD = '기간 내 기록 없음';
export const NO_LANDING = '첫 페이지 기록 없음';
export const NOT_MEASURABLE = '측정 불가';
export const PARTIAL_NOTE = '일부만 집계된 값입니다';

/** null은 0이 아니라 '—' */
export const numOrDash = (n: number | null) => (n === null ? NOT_AVAILABLE : num(n));
/** 일별 값: null은 확인하지 못한 날이다 */
export const dailyText = (n: number | null) => (n === null ? '확인 불가' : num(n));

/** 407.9 → '6분 48초' */
export function durationText(seconds: number | null): string {
  if (seconds === null) return NOT_AVAILABLE;
  const total = Math.round(seconds); // 먼저 반올림해야 '1분 60초'가 나오지 않는다
  const minutes = Math.floor(total / 60);
  return minutes > 0 ? `${num(minutes)}분 ${total % 60}초` : `${total}초`;
}

export type ChangeUnit = 'relative' | 'point';

/** 카드의 증감 한 줄. 비교할 수 없는 이유 전체는 comparisonNote가 한 번만 적는다 */
export function changeText(value: Compared, unit: ChangeUnit, comparison: VisitorSummary['comparison']): string {
  if (comparison !== 'ok') return '직전 기간과 비교 불가';
  if (value.current === null) return '계산 불가 · 이번 기간 값 없음';
  if (value.change === null) return value.previous === 0 ? '계산 불가 · 직전 0' : '계산 불가 · 직전 값 없음';
  const change = Math.abs(value.change) < 0.0005 ? 0 : value.change; // '-0.0%' 방지
  return `직전 대비 ${signedPercent(change)}${unit === 'point' ? 'p' : ''}`;
}

export function comparisonNote({ comparison, firstMeasuredOn }: Pick<VisitorSummary, 'comparison' | 'firstMeasuredOn'>): string | null {
  if (comparison === 'ok') return null;
  if (comparison === 'unknown') return '직전 기간과 비교할 수 없습니다';
  return cautionText('ga4_measurement_started_in_window', { measured: firstMeasuredOn, signUp: null });
}

const REACH_BROKEN = '측정 불가 · GA4 집계가 맞지 않거나 일부가 빠졌습니다';
const REACH_PROBLEM: Record<Exclude<ReachState, 'ok'>, string> = {
  not_defined: '이 도메인은 가입 페이지가 등록되지 않아 측정할 수 없습니다',
  inconsistent: REACH_BROKEN,
  truncated: REACH_BROKEN,
};
export const reachProblem = (state: ReachState) => (state === 'ok' ? null : REACH_PROBLEM[state]);
export const REACH_LIMITS = '로그인하려는 방문과 로그아웃 뒤 열리는 로그인 창도 포함합니다. 주소가 바뀌지 않는 회원가입 창은 잡히지 않습니다. 가입 완료 수가 아닙니다.';

export const LOGIN_RETURN_LIMITS = 'GA4가 기록한 유입 출처로 나눈 값입니다. 실제 로그인 성공 수가 아닙니다. GA4는 직접 재방문에 그 사람의 이전 출처를 최대 90일 이어 붙이므로, 예전에 로그인 창에서 돌아온 사람이 나중에 직접 들어온 방문도 여기에 포함됩니다.';

/** 'GA4 · host · 기간(n일, 한국 시간) · 직전 기간'. 성공한 블록이 없으면 host를 뺀다 */
export function scopeLine(scope: VisitorScopeInfo, host: string | null): string {
  return ['GA4', host, `${rangeText(scope.current)}(${num(scope.days)}일, 한국 시간)`, `직전 ${rangeText(scope.previous)}`].filter(Boolean).join(' · ');
}

export function exclusionText(scope: VisitorScopeInfo, internalTouched: number | null): string {
  if (!scope.excludeInternal) return '내부·테스트 화면이 포함된 전체 수치입니다.';
  const base = `첫 페이지가 ${scope.internalPrefixes.join(', ')}로 시작하는 세션을 뺐습니다.`;
  return internalTouched === null ? base : `${base} 남은 세션 중 ${num(internalTouched)}개는 도중에 내부 화면을 봤습니다.`;
}

const DEVICE_LABEL: Record<string, string> = { desktop: '데스크톱', mobile: '모바일', tablet: '태블릿', 'smart tv': '스마트 TV' };
export const deviceLabel = (raw: string) => DEVICE_LABEL[raw] ?? raw;
