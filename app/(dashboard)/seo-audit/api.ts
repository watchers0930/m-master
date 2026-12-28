// app/(dashboard)/seo-audit/api.ts
// SEO 진단 기능 전용 API 래퍼 (프론트 → /api/seo, /api/domains).
// 설계 §6 계약을 그대로 호출만 한다. 알고리즘/검증/소유권은 서버(lib/·app/api/) 책임.
// envelope 규약: 성공 { data: T } / 실패 { error: { code, message } } (설계 §6 공통 규약).
// 경로·메서드·요청/응답 형태는 설계 §6 을 정확히 따른다. runKey(UUID)는 호출부에서 생성해 전달.

import type { DomainDTO, Market } from '@/types/visibility';
import type {
  SeoAuditDTO, SeoKeywordSetPage, SeoLatestRankingPage, SeoOverviewDTO, SeoRankingDTO, SeoEngine, AuditMode, Paginated,
} from '@/types/seo';

/** 서버 에러 code 를 보존해 UI 분기(플랜/한도/충돌/예산 등)에 사용 */
export class SeoApiError extends Error {
  code: string;
  status: number;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'SeoApiError';
    this.status = status;
    this.code = code;
  }
}

const sessionExpired = () => new SeoApiError(401, 'unauthorized', '로그인이 만료되었습니다. 다시 로그인하세요.');

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  // 미인증이면 미들웨어가 /login 으로 돌려보내 200 HTML 이 온다 — 빈 결과로 오인하지 않는다(재설계 §3.0)
  if (res.redirected) throw sessionExpired();
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* 본문 없음/비JSON — 아래에서 status 로 처리 */
  }
  const body = (json ?? {}) as { data?: T; error?: { code?: string; message?: string } };
  if (!res.ok || body.error) {
    const code = body.error?.code ?? 'unknown';
    const message = body.error?.message ?? `요청 실패 (HTTP ${res.status})`;
    throw new SeoApiError(res.status, code, message);
  }
  if (body.data === undefined) throw sessionExpired();
  return body.data;
}

function jsonInit(method: string, payload: unknown): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  };
}

// ── 결과 요약 (GET /api/seo/overview) — 무과금. 일부 조회 실패는 200 + 해당 블록 state:'error' ──
export async function getOverview(domainId: string): Promise<SeoOverviewDTO> {
  return request<SeoOverviewDTO>(`/api/seo/overview?${new URLSearchParams({ domainId }).toString()}`);
}

// ── 신규 진단 / 동일 키 재요청 (POST /api/seo/audit) ───────────────
// 200=완료·재사용 / 202=pending. request() 는 res.ok(2xx) 를 모두 통과시키므로
// 두 경우 모두 SeoAuditDTO 를 반환한다(상태는 DTO.status 로 구분).
export interface RunAuditBody {
  domainId: string; // 소유 Domain cuid
  runKey: string; // 클라이언트 생성 UUID
  mode?: AuditMode; // 기술감사 모드(crawl 페이지수는 서버 정책)
  paths?: string[]; // 선택, 1~5개, '/'로 시작
  engines?: SeoEngine[]; // 선택, 1~2개, 중복 금지(naver는 ko-KR만)
  keywordIds?: string[]; // 선택, ≤10개, 해당 Domain·market 소속
  keywords?: string[]; // 선택, 주제(씨앗) 키워드 ≤20개 — 키워드 발견의 기준
}

export async function runAudit(body: RunAuditBody): Promise<SeoAuditDTO> {
  return request<SeoAuditDTO>('/api/seo/audit', jsonInit('POST', body));
}

// ── 상세/이력 조회 (GET /api/seo/audit) — 무과금 ──────────────────
export interface ListAuditParams {
  domainId: string;
  auditId?: string; // 지정 시 상세(단건)
  cursor?: string;
  limit?: number; // 기본 50·최대 100
}

/** auditId 지정 → 단건 상세 (checks·coverage 포함) */
export async function fetchAuditDetail(domainId: string, auditId: string): Promise<SeoAuditDTO> {
  const qs = new URLSearchParams({ domainId, auditId });
  return request<SeoAuditDTO>(`/api/seo/audit?${qs.toString()}`);
}

/** auditId 미지정 → 이력 목록(keyset) */
export async function listAudits(p: ListAuditParams): Promise<Paginated<SeoAuditDTO>> {
  const qs = new URLSearchParams({ domainId: p.domainId });
  if (p.cursor) qs.set('cursor', p.cursor);
  if (p.limit) qs.set('limit', String(p.limit));
  return request<Paginated<SeoAuditDTO>>(`/api/seo/audit?${qs.toString()}`);
}

// ── 기존 실행 재개 (POST /api/seo/audit/[id]/resume) — 과금 가능 ───
export async function resumeAudit(auditId: string): Promise<SeoAuditDTO> {
  return request<SeoAuditDTO>(`/api/seo/audit/${auditId}/resume`, jsonInit('POST', {}));
}

// ── 저장 키워드·수요·기회 (GET /api/seo/keywords) — 무과금 ────────
export type KeywordSet = 'current' | 'previous';
export interface ListKeywordsParams {
  domainId: string;
  set: KeywordSet; // 현재 주제 / 이전 진단
  engine?: SeoEngine;
  market?: Market;
  search?: string; // ≤200자
  cursor?: string;
  limit?: number; // 기본 50·최대 100
}

export async function listKeywords(p: ListKeywordsParams): Promise<SeoKeywordSetPage> {
  const qs = new URLSearchParams({ domainId: p.domainId, set: p.set });
  if (p.engine) qs.set('engine', p.engine);
  if (p.market) qs.set('market', p.market);
  if (p.search) qs.set('search', p.search);
  if (p.cursor) qs.set('cursor', p.cursor);
  if (p.limit) qs.set('limit', String(p.limit));
  return request<SeoKeywordSetPage>(`/api/seo/keywords?${qs.toString()}`);
}

// ── bounded 리서치·볼륨 갱신 (POST /api/seo/keywords) — scope=research
export interface ResearchKeywordsBody {
  domainId: string;
  runKey: string;
  keywords?: string[]; // 주제(씨앗) 키워드 — 각 80자·10단어 이하, 최대 20·중복 제거(lib/seo/seed-keywords.ts)
}

export async function researchKeywords(body: ResearchKeywordsBody): Promise<SeoAuditDTO> {
  return request<SeoAuditDTO>('/api/seo/keywords', jsonInit('POST', body));
}

// ── 저장 스냅샷 이력 (GET /api/seo/rankings) — 무과금 ─────────────
/** latest = 현재 주제 키워드의 최신 관측(기간 제한 없음) / history = 지난 기록. latest 에 keywordId·from·to 를 보내면 400 */
export type RankingView = 'latest' | 'history';
export interface ListRankingsParams {
  domainId: string;
  view: RankingView;
  keywordId?: string;
  engine?: SeoEngine;
  device?: string;
  from?: string; // 기본 최근 30일·최대 366일
  to?: string;
  cursor?: string;
  limit?: number;
}

export async function listRankings(p: ListRankingsParams): Promise<Paginated<SeoRankingDTO> | SeoLatestRankingPage> {
  const qs = new URLSearchParams({ domainId: p.domainId, view: p.view });
  if (p.keywordId) qs.set('keywordId', p.keywordId);
  if (p.engine) qs.set('engine', p.engine);
  if (p.device) qs.set('device', p.device);
  if (p.from) qs.set('from', p.from);
  if (p.to) qs.set('to', p.to);
  if (p.cursor) qs.set('cursor', p.cursor);
  if (p.limit) qs.set('limit', String(p.limit));
  return request<Paginated<SeoRankingDTO> | SeoLatestRankingPage>(`/api/seo/rankings?${qs.toString()}`);
}

// ── 최대 10조합 순위 갱신 (POST /api/seo/rankings) — scope=ranking ─
export interface RefreshRankingsBody {
  domainId: string;
  runKey: string;
  keywordIds: string[]; // ≤10
  engines: SeoEngine[]; // 1~2개, 중복 금지 (실제 조합 ≤10)
}

export async function refreshRankings(body: RefreshRankingsBody): Promise<SeoAuditDTO> {
  return request<SeoAuditDTO>('/api/seo/rankings', jsonInit('POST', body));
}

// ── 도메인 목록 (GET /api/domains) — 기존 GEO Domain 재사용 ────────
// 설계 §8: SEO 전용 Domain 등록 폼 중복 구현 금지. 기존 목록을 공유해 선택만 한다.
export async function listDomains(limit = 100): Promise<DomainDTO[]> {
  return request<DomainDTO[]>(`/api/domains?limit=${limit}`);
}

// ── 6-5 정기 재진단 주기 (GET·PUT /api/seo/reaudit) — 설정만, 무과금 ──
export type ReauditDays = 7 | 14 | 30 | null;
export async function getReaudit(): Promise<{ days: ReauditDays }> {
  return request<{ days: ReauditDays }>('/api/seo/reaudit');
}
export async function setReaudit(days: ReauditDays): Promise<{ days: ReauditDays }> {
  return request<{ days: ReauditDays }>('/api/seo/reaudit', jsonInit('PUT', { days }));
}

// ── 정기 재진단 견적 (GET /api/seo/reaudit/quote) — 읽기 전용, 무과금 (minteq 설계 §3.5) ──
// 금액은 서버가 검증된 단가로만 계산한다. 단가가 없거나 오래됐으면 cost_unknown·estimateKrw null(추정치를 만들지 않음).
export type ReauditQuoteStatus = 'ok' | 'no_base_audit' | 'cost_unknown';
export interface ReauditQuoteDomain {
  domainId: string;
  host: string;
  baseAuditId: string | null;
  status: ReauditQuoteStatus;
  estimateKrw: number | null;
  basis: { operation: string; units: number; krw: number }[];
  excluded: string[];
  unknownReason: string | null;
}
export interface ReauditQuote {
  quotedAt: string;
  days: ReauditDays;
  planLimits: { seoAuditsPerMonth: number; monthlyBudgetKrw: number };
  domains: ReauditQuoteDomain[];
  total: { estimateKrw: number | null; complete: boolean; note: string };
  truncated: boolean;
}
export async function getReauditQuote(): Promise<ReauditQuote> {
  return request<ReauditQuote>('/api/seo/reaudit/quote');
}

/** 화면에 보일 오류 문구. 서버가 준 메시지는 그대로 전달한다 */
export function errorText(err: unknown): string | null {
  if (!err) return null;
  return err instanceof Error ? err.message : '요청을 처리하지 못했습니다';
}
