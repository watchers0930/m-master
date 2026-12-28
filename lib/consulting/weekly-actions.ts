import type { WeeklyAction, WeeklyDestination, WeeklyEvidenceId, WeeklyVerdict } from '@/types/consulting-weekly';
import type { PerformanceSummary } from '@/types/marketing-performance';
type Item = [string, WeeklyDestination | null, WeeklyEvidenceId[], string, string];
const sessions: WeeklyEvidenceId[] = ['ga4_sessions'];
const first: WeeklyEvidenceId[] = ['ga4_sessions', 'ga4_form_start'];
const second: WeeklyEvidenceId[] = ['ga4_form_start', 'ga4_sign_up'];
const definitions: Record<string, Item[]> = {
  inflow: [['측정 태그와 연결 주소 확인','settings',sessions,'세션 수','사이트의 측정 태그와 GA4에 연결된 주소가 올바른지 살펴보세요.'],['유입 경로 확인','analytics',sessions,'세션 수','방문자가 어떤 경로로 들어오는지 확인하세요.'],['다음 주 세션 재확인','analytics',sessions,'세션 수','다음 주에 세션 수가 달라졌는지 살펴보세요.']],
  sessions_to_form_start: [['가입 진입 경로 점검',null,first,'가입 폼 시작 이벤트 수','방문자가 가입 폼에 들어가는 경로를 직접 살펴보세요.'],['유입 출처별 방문과 가입 비교','analytics',first,'가입 폼 시작 이벤트 수','유입 출처별 방문과 가입 수를 비교해 차이를 살펴보세요.'],['다음 주 가입 폼 시작 재확인','analytics',first,'가입 폼 시작 이벤트 수','다음 주에 가입 폼 시작 이벤트 수를 다시 살펴보세요.']],
  form_start_to_sign_up: [['PC와 모바일에서 가입 끝까지 해보기',null,second,'가입 이벤트 수','PC와 모바일에서 각각 가입을 끝까지 진행해 보세요.'],['입력 항목·인증·오류 문구 점검',null,second,'가입 이벤트 수','가입 과정의 입력 항목과 인증 절차, 오류 문구를 살펴보세요.'],['다음 주 가입 재확인','analytics',second,'가입 이벤트 수','다음 주에 가입 이벤트 수를 다시 살펴보세요.']],
  ga4_not_connected: [['GA4 연결','settings',sessions,'세션 수','설정에서 이 도메인에 GA4를 연결하세요.'],['가입 이벤트 2종 수신 확인',null,second,'가입 이벤트 수','가입 폼 시작과 가입 완료 이벤트가 각각 수신되는지 살펴보세요.'],['연결 후 이 화면 재확인',null,sessions,'세션 수','연결을 마친 뒤 이 화면을 다시 불러오세요.']],
  ga4_error: [['다시 조회',null,sessions,'세션 수','위의 다시 조회를 눌러 GA4 수치를 다시 불러오세요.'],['GA4 연결 상태 확인','settings',sessions,'세션 수','설정에서 GA4 연결 상태를 살펴보세요.'],['복구 후 지표 재확인','analytics',sessions,'세션 수','연결이 복구되면 성과 화면에서 지표를 다시 살펴보세요.']],
  ga4_incomplete: [['첫 측정일과 데이터 품질 확인','analytics',sessions,'세션 수','성과 화면에서 첫 측정일과 데이터 품질을 살펴보세요.'],['가입 이벤트 2종 수신 확인',null,second,'가입 이벤트 수','가입 폼 시작과 가입 완료 이벤트가 각각 수신되는지 살펴보세요.'],['30일이 채워진 뒤 재확인','analytics',sessions,'세션 수','측정 기간이 30일을 채운 뒤 지표를 다시 살펴보세요.']],
  not_sequential: [['이벤트 중복·누락 확인',null,first,'단계별 이벤트 수','각 단계에서 이벤트가 중복되거나 빠지는지 살펴보세요.'],['단계별 수치 확인','analytics',first,'단계별 이벤트 수','성과 화면에서 각 단계의 이벤트 수를 비교하세요.'],['수정 후 재확인','analytics',first,'단계별 이벤트 수','계측을 수정한 뒤 단계별 수치를 다시 살펴보세요.']],
  signup_exceeds_form_start: [['가입 폼 시작 이벤트가 빠지는 화면 확인',null,second,'가입 폼 시작 이벤트 수','가입 폼이 표시되는 화면에서 시작 이벤트가 빠지는 곳을 찾아보세요.'],['폼을 거치지 않는 가입 경로 확인',null,second,'가입 이벤트 수','가입 폼을 거치지 않고 가입할 수 있는 경로가 있는지 살펴보세요.'],['수정 후 재확인','analytics',second,'가입 이벤트 수','계측을 수정한 뒤 가입 폼 시작과 가입 수를 다시 비교하세요.']],
};
/** 광고 효율 근거(광고 수집 완전 + 가입당 광고비 계산 가능할 때만 — weekly.ts) */
export type AdEfficiency = { costKrw: number; costPerSignupKrw: number };
/** 광고 수집이 완전하고 가입당 광고비를 계산할 수 있을 때만 광고 효율 근거를 낸다 */
export function adEfficiency(s: PerformanceSummary): AdEfficiency | null {
  return s.ads.state === 'ok' && s.ads.data.coverage.complete && s.cost_per_signup.state === 'ok'
    ? { costKrw: s.ads.data.cost_krw, costPerSignupKrw: s.cost_per_signup.krw } : null;
}
const won = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`;
export function weeklyActions(verdict: WeeklyVerdict, adsOk: boolean, ad: AdEfficiency | null = null): [WeeklyAction, WeeklyAction, WeeklyAction] {
  const key = verdict.state === 'held' ? verdict.reason : verdict.code;
  const items = definitions[key].map(item => [...item] as Item);
  if (key === 'inflow' && adsOk) items[1] = ['광고 노출과 연결 주소 확인','ads',['ads_cost','ga4_sessions'],'세션 수','광고가 노출되는지와 연결 주소가 올바른지 살펴보세요.'];
  // 가입 단계 병목에서 세 번째 '다음 주 재확인' 대신, 계산된 광고비·가입당 광고비로 광고 효율을 점검하게 한다
  if (ad && (key === 'sessions_to_form_start' || key === 'form_start_to_sign_up'))
    items[2] = ['광고 효율 점검','ads',['ads_cost','ads_cost_per_signup'],'가입당 광고비',
      `광고비 ${won(ad.costKrw)}, 전체 가입당 ${won(ad.costPerSignupKrw)}입니다. 마케팅 성과의 출처별 기여에서 광고 유입의 가입을 확인하고, 클릭은 있는데 가입이 없는 키워드·소재를 점검하세요.`];
  return items.map(([title,destination,evidenceIds,measure,description], i) => ({ id:`${key}.${i+1}`, priority:(i+1) as 1|2|3, title, description, measure, evidenceIds, destination })) as [WeeklyAction, WeeklyAction, WeeklyAction];
}
