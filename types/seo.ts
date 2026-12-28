import type { SourceFreshness } from "@/types/consulting-weekly";
import type { Market } from "@/types/visibility"; // MARKETS 재사용

export type SeoEngine = "google" | "naver";
export type AuditScope = "technical" | "research" | "ranking" | "full";
export type AuditMode = "instant" | "crawl";
export type AuditStatus = "pending" | "completed" | "partial" | "failed";
export type CheckStatus =
  "pass" | "warning" | "fail" | "unknown" | "not_applicable";
export type RankStatus =
  | "ranked"
  | "not_found_in_range"
  | "no_result"
  | "unsupported"
  | "failed"
  | "pending";
export type RankSource = "serp" | "labs";

export type CheckSource = "direct" | "provider";
export type DirectReason = "blocked_address" | "cross_host_redirect" | "too_many_redirects" | "timeout" | "deadline" | "too_large" | "read_failed" | "http_5xx" | "unparseable" | "not_html" | "partial" | "not_checked";
export interface CheckObservation {
  source: CheckSource;
  status: CheckStatus;
  url: string | null;
  observedAt: string | null;
  httpStatus: number | null;
  reason: DirectReason | null;
  detail: Record<string, string | number | boolean | null>;
}
export type ScoreVersion = "v1" | "v2";
export type ScoreView =
  | { kind: "score"; score: number; coverage: number; version: ScoreVersion }
  | { kind: "insufficient"; coverage: number | null; version: ScoreVersion };
export interface ScoreComparability {
  comparable: boolean;
  reasons: ("version_changed" | "scope_changed" | "pages_changed" | "insufficient")[];
}

export interface SeoCheckResult {
  key: string; // 체크 식별자(§4.2 15개)
  label: string;
  status: CheckStatus;
  weight: number; // §4.2 가중치
  detail: string; // 판정 설명(사용자용)
  evaluatedSamples: number; // 평가 표본 수
  failedSamples: number;
  affectedUrls: string[]; // 최대 20개
  recommendation: string | null;
  subFindings?: { label: string; status: CheckStatus }[]; // 다중기준 하위 근거
  source?: CheckSource;
  observations?: CheckObservation[];
  conflict?: boolean;
  unknownSamples?: number;
  sample?: { checked: number; failed: number; unknown: number; limit: number };
  note?: string;
}

export interface SeoAuditDTO {
  id: string;
  domainId: string;
  market: Market;
  scope: AuditScope;
  mode: AuditMode | null;
  status: AuditStatus;
  technicalScore: number | null; // null=비포함/판정부족
  scoreVersion: string; // 'v1'
  coverage: number | null; // 0~1. 0.7 미만이면 UI '참고 점수' 배지
  checks: SeoCheckResult[];
  costKrw: number; // 조회용 합계
  crawledPages: number | null; // 벤더 실제 처리 페이지
  requestedPages: number | null; // 사용자 요청 상한
  createdAt: string; // ISO8601 UTC
  completedAt: string | null;
  tasks: AuditTaskStatus[]; // 세부 작업 상태(민감필드 제외)
  failReason: string | null;
}

// SeoTask의 '공개 가능한' 상태만 (vendorTaskId·frozenInput 제외)
export interface AuditTaskStatus {
  failedUrls?: string[];
  operation: string;
  status: "pending" | "claimed" | "submitted" | "completed" | "partial" | "skipped" | "failed" | "uncertain";
  itemKey: string;
  failReason: string | null;
}

export interface SeoKeywordDTO {
  id: string;
  keyword: string;
  market: Market;
  engine: SeoEngine;
  searchVolume: number | null;
  volumeScale: string | null;
  volumePeriod: string | null;
  competition: number | null; // 광고 경쟁도(SEO 난이도 아님)
  competitionRaw: string | null;
  difficulty?: number | null;
  cpc?: number | null;
  adCompetition?: string | null;
  adValue?: number | null;
  rank: number | null; // 직접 SERP 최신 유효 캐시
  rankStatus: RankStatus | null;
  rankObservedAt: string | null;
  isOpportunity: boolean; // §5.2 기회 판정(볼륨 있음 + 11~30위 또는 범위 내 미발견)
  metricsUpdatedAt: string | null;
}

export interface SeoRankingDTO {
  id: string;
  keywordId: string;
  keyword: string;
  market: Market;
  engine: SeoEngine;
  device: string;
  rank: number | null;
  rankAbsolute: number | null;
  matchedUrl: string | null;
  status: RankStatus;
  source: RankSource;
  sourceObservedAt: string | null; // Labs 기준 시각
  returnedRange: number | null;
  requestedPages: number | null;
  verdict: RankVerdict;
  capturedAt: string; // 수집 시각
}

export interface Paginated<T> {
  items: T[];
  nextCursor: string | null;
}

export type SeoBlock<T> = { state: "ok"; data: T } | { state: "none" } | { state: "error" };
export type RankVerdict = "inside" | "outside" | "unverified" | "inconclusive" | "labs";
export interface TopicBasis { auditId: string; status: "completed" | "partial"; createdAt: string; completedAt: string | null; seedKeywords: string[] }
export interface KeywordCounts { total: number; opportunities: number }
export interface TechnicalOverview { auditId: string; scope: "full" | "technical"; mode: AuditMode | null; completedAt: string; crawledPages: number | null; requestedPages: number | null; score: ScoreView; counts: Record<CheckStatus, number> }
export interface RankSummary { inside: number; outside: number; unverified: number; inconclusive: number; labsOnly: number; unmeasured: number; observedFrom: string | null; observedTo: string | null; checkedRange: { min: number; max: number } | null }
export interface TopicOverview { basis: TopicBasis | null; newerAttempt: { auditId: string; status: "pending" | "failed"; at: string } | null; current: KeywordCounts | null; previous: KeywordCounts; rankings: SeoBlock<RankSummary> }
export interface SeoOverviewDTO { domainId: string; market: Market; checkedAt: string; freshness: SourceFreshness; technical: SeoBlock<TechnicalOverview>; topic: SeoBlock<TopicOverview> }
export interface SeoKeywordSetPage extends Paginated<SeoKeywordDTO> { basis: TopicBasis | null; counts: KeywordCounts | null }
export interface SeoLatestRankingPage extends Paginated<SeoRankingDTO> { basis: TopicBasis | null }

// 정기 재진단 1회 예상 비용(GET /api/seo/reaudit/quote, minteq 설계 §3.5). 읽기 전용 — 금액은 검증된 단가(estimate)로만 계산한다.
export type ReauditQuoteStatus = "ok" | "no_base_audit" | "cost_unknown";
export interface ReauditQuoteBasis { operation: string; units: number; krw: number }
export interface ReauditQuoteDomainDTO {
  domainId: string;
  host: string;
  baseAuditId: string | null;
  status: ReauditQuoteStatus;
  estimateKrw: number | null; // ok일 때만 숫자. 미확인을 0으로 쓰지 않는다
  basis: ReauditQuoteBasis[];
  excluded: string[];
  unknownReason: string | null;
}
export interface ReauditQuoteDTO {
  quotedAt: string;
  days: 7 | 14 | 30 | null;
  planLimits: { seoAuditsPerMonth: number; monthlyBudgetKrw: number };
  domains: ReauditQuoteDomainDTO[];
  total: { estimateKrw: number | null; complete: boolean; note: string };
  truncated: boolean;
}
