import type { DateRange, StepKey } from '@/types/marketing-performance';
export type HoldReason = 'ga4_not_connected' | 'ga4_error' | 'ga4_incomplete' | 'not_sequential' | 'signup_exceeds_form_start';
export type WeeklyVerdict = { state: 'bottleneck'; code: 'inflow' | StepKey; title: string; sentence: string } | { state: 'held'; reason: HoldReason; title: string; sentence: string };
export type WeeklyEvidenceId = 'ga4_sessions' | 'ga4_form_start' | 'ga4_sign_up' | 'ga4_sign_up_previous' | 'ads_cost' | 'ads_cost_per_signup';
export interface WeeklyEvidence { id: WeeklyEvidenceId; label: string; source: 'ga4' | 'ads'; value: number | null; unit: '건' | '원'; period: DateRange; note: string | null }
export type WeeklyDestination = 'analytics' | 'settings' | 'ads';
export interface WeeklyAction { id: string; priority: 1 | 2 | 3; title: string; description: string; measure: string; evidenceIds: WeeklyEvidenceId[]; destination: WeeklyDestination | null }
export type FreshnessState = 'fresh' | 'stale' | 'never_collected' | 'not_connected' | 'error' | 'future';
export interface SourceFreshness { source: 'seo' | 'geo' | 'ga4'; state: FreshnessState; observedAt: string | null; ageDays: number | null; newerAttempt: { status: 'partial' | 'failed'; at: string } | null }
export interface WeeklyReviewDTO { domainId: string; ruleVersion: 'weekly-v1'; period: { days: 30; current: DateRange; previous: DateRange; timeZone: 'Asia/Seoul' }; verdict: WeeklyVerdict; comparison: { current: number; previous: number; difference: number; changeRate: number | null } | null; evidence: WeeklyEvidence[]; actions: [WeeklyAction, WeeklyAction, WeeklyAction]; cautions: string[]; freshness: [SourceFreshness, SourceFreshness, SourceFreshness]; checkedAt: string; reserveKrw: number }
