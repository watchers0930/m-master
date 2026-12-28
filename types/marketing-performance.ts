import type { Ga4Block } from '@/types/ga4';
import type { Market } from '@/types/visibility';

export type PerformanceDays = 7 | 30 | 90;
export interface DateRange { from: string; to: string }          // YYYY-MM-DD, 양 끝 포함
export interface PerformancePeriod {
  days: PerformanceDays; current: DateRange; previous: DateRange; time_zone: 'Asia/Seoul';
}

/** GA4가 아닌 블록. no_data와 error를 0으로 바꾸지 않는다. */
export type DataBlock<T, R extends string> =
  | { state: 'ok'; data: T }
  | { state: 'no_data'; reason: R }
  | { state: 'error'; code: 'query_failed'; retryable: true };

// ── summary ──
export interface PeriodTotals { sessions: number; form_start: number; sign_up: number }
export interface Ga4Totals {
  current: PeriodTotals; previous: PeriodTotals;
  first_measured_on: string | null;          // 이 호스트의 첫 세션 날짜
  sign_up_first_seen_on: string | null;      // 첫 sign_up 날짜(참고. 계측 시작일의 증거는 아니다)
  current_complete: boolean; previous_complete: boolean;
}
export type VerdictCode =
  | 'data_incomplete' | 'zero_signup_more_sessions' | 'zero_signup'
  | 'signup_up' | 'signup_down' | 'signup_flat_sessions_down' | 'signup_flat';
export type CautionCode =
  | 'ga4_thresholded' | 'ga4_time_zone_differs' | 'ga4_time_zone_unknown'
  | 'ga4_recent_days_may_change' | 'ga4_measurement_started_in_window' | 'sign_up_first_seen_in_window';
export interface Verdict {
  code: VerdictCode; sentence: string;
  basis: { current: PeriodTotals; previous: PeriodTotals } | null;  // 합계 조회 실패면 null
  cautions: CautionCode[];
}
export interface SignupComparison {
  current: number; previous: number; difference: number;
  change_rate: number | null;                // 직전 0건이면 null
  current_share: number | null;              // 두 기간 합이 0이면 null
}
export type StepKey = 'sessions_to_form_start' | 'form_start_to_sign_up';
export type SignupSteps =
  | { state: 'ok'; check_step: StepKey; drop: number }
  | { state: 'not_sequential' } | { state: 'held' };

export interface AdsSummary {
  imp_cnt: number; clk_cnt: number; cost_krw: number; ccnt: number;   // 캠페인 행만, 비용은 VAT 별도
  accounts: { id: string; label: string; status: string; stats_synced_at: string | null }[];
  coverage: {
    complete: boolean;
    serving_since: string | null;            // MINTEQ 기록상 소재를 처음 켠 KST 날짜(계정 중 가장 이른 날)
    missing_days: string[];                  // 수집을 확인하지 못한 날짜
  };
}
export interface VisibilitySummary {
  domain: { id: string; url: string }; market: Market;
  valid_samples: number; mentioned_count: number; mention_rate: number | null;
  citation_valid_samples: number; cited_count: number; citation_rate: number | null;
  last_captured_at: string | null;
}
export type CostPerSignup =
  | { state: 'ok'; krw: number }             // 원 단위 반올림
  | { state: 'unavailable'; reason: 'zero_signup' | 'ga4_incomplete' | 'ads_incomplete' | 'ads_no_data' };

export interface PerformanceSummary {
  period: PerformancePeriod;
  verdict: Verdict;
  signups: SignupComparison | null;          // 두 기간 중 하나라도 불완전하면 null
  steps: SignupSteps;
  cost_per_signup: CostPerSignup;
  ga4: Ga4Block<Ga4Totals>;
  ads: DataBlock<AdsSummary, 'not_connected' | 'never_served'>;
  visibility: DataBlock<VisibilitySummary, 'no_domain' | 'no_samples'>;
}

// ── sources ──
export type SourceChannel = 'ads' | 'blog' | 'press' | 'ai' | 'search' | 'direct' | 'other';
export interface SourceRow { channel: SourceChannel; label: string; sessions: number; session_share: number | null; sign_up: number }
export interface SourcesData {
  rows: SourceRow[];                         // 항상 7행, 위 순서. 0도 포함
  totals: { sessions: number; sign_up: number };        // 차원 없이 따로 조회한 전체값
  unallocated: { sessions: number; sign_up: number };   // 전체값 − 행 합계. 음수도 그대로
  partial: boolean;
  before_utm: boolean;                       // 기간 시작이 2026-12-16보다 앞섬
}
export interface PerformanceSources { period: PerformancePeriod; sources: Ga4Block<SourcesData> }

// ── daily ──
export interface DailySessions { date: string; sessions: number | null }  // null = 확인 불가
export interface PerformanceDaily { period: PerformancePeriod; daily: Ga4Block<DailySessions[]> }

// ── activities ──
export type ActivityKind = 'blog' | 'press' | 'ad' | 'other';
export interface ActivityItem {
  id: string; origin: 'published' | 'manual';
  date: string;                              // KST 날짜
  title: string;
  kind: ActivityKind | 'cafe' | 'instagram' | 'facebook';
  url: string | null;                        // 안전한 http(s)만
  url_text: string | null;                   // URL이 아닌 기존 값(카페 이름 등)
  target_name: string | null;
  possible_duplicate: boolean;
  deletable: boolean;                        // manual만 true
}
export interface ActivitiesData {
  range: DateRange;                          // to = KST 오늘
  items: ActivityItem[];                     // 날짜 오름차순
  undated: Omit<ActivityItem, 'date'>[];     // 발행 시각이 없는 기록, 최대 20건
  truncated: boolean;
}
