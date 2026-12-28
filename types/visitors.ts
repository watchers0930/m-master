import type { Ga4Block } from '@/types/ga4';

export type VisitorPeriod = 'today' | 'this_week' | 'this_month' | '7d' | '30d' | '90d' | '365d';
export interface VisitorDateRange { from: string; to: string }        // YYYY-MM-DD, 양 끝 포함

export interface VisitorScopeInfo {
  period: VisitorPeriod;
  days: number;                             // 현재 = 직전 일수
  current: VisitorDateRange;                // to는 항상 오늘(KST)
  previous: VisitorDateRange;
  timeZone: 'Asia/Seoul';                   // 날짜 계산 기준. 속성 시간대는 각 블록 meta.time_zone
  excludeInternal: boolean;
  internalPrefixes: string[];               // 화면 설명용. 서버 상수를 그대로 내려준다
}

/** change: 수·시간은 상대 변화율(0.12 = +12%), 비율은 차이(0.02 = +2%p). 계산할 수 없으면 null */
export interface Compared { current: number | null; previous: number | null; change: number | null }
export type ComparisonState =
  | 'ok'
  | 'before_measurement'                    // 직전 기간이 첫 측정일보다 앞선다
  | 'unknown';                              // 첫 측정일을 확인하지 못했거나 표본·누락이 있다

export type ReachState = 'ok' | 'not_defined' | 'inconsistent' | 'truncated';
export interface SignupReach {
  state: ReachState;                        // ok가 아니면 아래 값은 모두 null
  reached: Compared;                        // 가입·로그인 화면을 본 세션
  rate: Compared;                           // reached / sessions
  loginReturn: number | null;               // 현재 도달 중 로그인 복귀 출처 세션
  signupScreen: number | null;              // 현재 도달 중 회원가입 화면을 본 세션
}
export interface VisitorSummary {
  sessions: Compared;
  engagementRate: Compared;                 // 0~1
  averageSessionSeconds: Compared;
  reach: SignupReach;
  comparison: ComparisonState;
  firstMeasuredOn: string | null;
  internalTouched: number | null;           // 제외 후에도 도중에 내부 화면을 본 세션. 제외가 꺼지면 null
}

export interface LandingRow {
  path: string | null;                      // null = 첫 페이지 기록 없음
  sessions: number;
  reached: number | null;                   // path가 null이거나 reach가 ok가 아니면 null
  reachRate: number | null;
}
export interface VisitorLandings {
  rows: LandingRow[];                       // 상위 20
  totalSessions: number;
  otherSessions: number;                    // 수신한 행 중 표시하지 않은 세션의 합
  reachState: ReachState;
}

export interface DailyVisit { date: string; sessions: number | null; views: number | null }  // null = 확인 불가
export interface VisitorDaily { points: DailyVisit[] }

export interface PageRow { path: string; title: string | null; titleCount: number; views: number; sessions: number }
export interface VisitorPages { rows: PageRow[]; totalViews: number; otherViews: number; pathCount: number }

export interface ShareRow { label: string; sessions: number; share: number | null }
export interface VisitorDevices {
  totalSessions: number;
  devices: ShareRow[]; browsers: ShareRow[];   // 각 상위 10
  otherDevices: number; otherBrowsers: number;
}

export type LoginReturnSource = 'accounts.google.com' | 'nid.naver.com';
export interface SourceRow { source: string; medium: string; sessions: number; share: number | null }
export interface LoginReturn {
  sessions: number;
  shareOfTotal: number | null;              // 복귀 / 전체 세션
  bySource: {
    source: LoginReturnSource; medium: 'referral'; sessions: number;
    daily: { date: string; sessions: number | null }[];
    landings: { path: string | null; sessions: number }[];   // 상위 5
  }[];                                      // 항상 2개, 세션 0이어도 포함
}
export interface VisitorInflow {
  totalSessions: number;
  baseSessions: number;                     // 전체 − 로그인 복귀. SourceRow.share의 분모
  rows: SourceRow[];                        // 로그인 복귀를 뺀 상위 10
  otherSessions: number;                    // 수신한 행 중 표시하지 않은 출처의 합
  partial: boolean;                         // 잘림·표본·임계값·(other)
  loginReturn: LoginReturn;
}

export interface VisitorsData {
  scope: VisitorScopeInfo;
  summary: Ga4Block<VisitorSummary>;        // 배치 A
  landings: Ga4Block<VisitorLandings>;      // 배치 A
  daily: Ga4Block<VisitorDaily>;            // 배치 B
  pages: Ga4Block<VisitorPages>;            // 배치 B
  devices: Ga4Block<VisitorDevices>;        // 배치 C
  inflow: Ga4Block<VisitorInflow>;          // 배치 C
}
