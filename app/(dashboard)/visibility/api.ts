// app/(dashboard)/visibility/api.ts
// AI 가시성 기능 전용 API 래퍼 (프론트 → /api/visibility, /api/domains).
// 설계 §3 계약을 그대로 호출만 한다. 알고리즘/검증은 서버(lib/·app/api/) 책임.
// envelope 규약: 성공 { data: T } / 실패 { error: { code, message } } (설계 §3 공통 규약).

import type { CitationPage, EngineCost, VisibilityOverview } from '@/types/visibility-overview';
import type {
  VisibilityQueryDTO,
  DomainDTO,
  EngineId,
  Market,
  Frequency,
  SnapshotStatus,
} from '@/types/visibility';

/** 서버 에러 code 를 보존해 UI 분기(플랜/한도/간격 등)에 사용 */
export class VisibilityApiError extends Error {
  code: string;
  status: number;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'VisibilityApiError';
    this.status = status;
    this.code = code;
  }
}

const SESSION_EXPIRED = '로그인이 만료되었습니다. 다시 로그인하세요.';

/**
 * 응답 봉투 전체를 돌려준다(목록은 data 밖의 nextCursor·engineCosts도 필요하다).
 * 미인증이면 미들웨어가 /login 으로 돌려보내 200 HTML이 온다 → 이동됨·data 없음을 로그인 만료로 안내한다(설계 §3.0).
 */
async function send<B extends { data: unknown }>(url: string, init?: RequestInit): Promise<B> {
  const res = await fetch(url, init);
  if (res.redirected) throw new VisibilityApiError(401, 'unauthorized', SESSION_EXPIRED);
  let json: unknown = null;
  try {
    json = await res.json();
  } catch (error) {
    if (init?.signal?.aborted) throw error; // 필터 변경으로 취소된 요청은 로그인 만료가 아니다
  }
  const body = (json ?? {}) as { data?: unknown; error?: { code?: string; message?: string } };
  if (!res.ok || body.error) {
    const code = body.error?.code ?? 'unknown';
    const message = body.error?.message ?? `요청 실패 (HTTP ${res.status})`;
    throw new VisibilityApiError(res.status, code, message);
  }
  if (body.data === undefined || body.data === null) throw new VisibilityApiError(401, 'unauthorized', SESSION_EXPIRED);
  return body as B;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  return (await send<{ data: T }>(url, init)).data;
}

function jsonInit(method: string, payload: unknown): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  };
}

// ── 요약 (GET /api/visibility/overview) ───────────────────────────
export interface ScopeFilters {
  market: Market;
  queryId: string | null;
  domainId: string | null;
  engine: EngineId | null;
}
/** 기간은 둘 다 있거나 둘 다 없다. 없으면 서버가 기본 기간(어제까지 30일)을 정한다. */
export type OverviewFilters = ScopeFilters & { range: { from: string; to: string } | null };
/** 요약 응답의 filters 값을 그대로 넘긴다 — 자정을 넘겨도 페이지 사이 조건이 같다. */
export type CitationFilters = ScopeFilters & { from: string; to: string };

function scopeParams(f: ScopeFilters, range: { from: string; to: string } | null): URLSearchParams {
  const qs = new URLSearchParams({ market: f.market });
  if (f.queryId) qs.set('queryId', f.queryId);
  if (f.domainId) qs.set('domainId', f.domainId);
  if (f.engine) qs.set('engine', f.engine);
  if (range) {
    qs.set('from', range.from);
    qs.set('to', range.to);
  }
  return qs;
}

export function fetchOverview(f: OverviewFilters, signal?: AbortSignal): Promise<VisibilityOverview> {
  return request<VisibilityOverview>(`/api/visibility/overview?${scopeParams(f, f.range)}`, { signal });
}

// ── 인용 상세 (GET /api/visibility/citations) ─────────────────────
const CITATION_PAGE_SIZE = 100;

export function fetchCitations(f: CitationFilters, cursor?: string, signal?: AbortSignal): Promise<CitationPage> {
  const qs = scopeParams(f, f);
  qs.set('limit', String(CITATION_PAGE_SIZE));
  if (cursor) qs.set('cursor', cursor);
  return request<CitationPage>(`/api/visibility/citations?${qs}`, { signal });
}

// ── 질문 목록 (GET /api/visibility/queries) ───────────────────────
export interface ListQueriesParams {
  active?: boolean;
  domainId?: string;
  market?: Market;
  limit?: number;
  cursor?: string;
}

export interface QueryListPage {
  data: VisibilityQueryDTO[];
  nextCursor: string | null;
  engineCosts: EngineCost[] | null; // 첫 페이지에만 있다
}

export async function listVisibilityQueries(p: ListQueriesParams = {}): Promise<QueryListPage> {
  const qs = new URLSearchParams();
  if (p.active !== undefined) qs.set('active', String(p.active));
  if (p.domainId) qs.set('domainId', p.domainId);
  if (p.market) qs.set('market', p.market);
  if (p.limit) qs.set('limit', String(p.limit));
  if (p.cursor) qs.set('cursor', p.cursor);
  return send<QueryListPage>(`/api/visibility/queries?${qs}`);
}

// ── 질문 생성 (POST /api/visibility/queries) ──────────────────────
export interface CreateQueryBody {
  query: string;
  domainId?: string | null;
  market?: Market;
  engines?: EngineId[];
  brandAliases: string[];
  competitorAliases?: string[];
  frequency?: Frequency;
  active?: boolean;
}

export async function createVisibilityQuery(
  body: CreateQueryBody,
): Promise<VisibilityQueryDTO> {
  return request<VisibilityQueryDTO>('/api/visibility/queries', jsonInit('POST', body));
}

// ── 질문 수정 (PATCH /api/visibility/queries/[id]) ────────────────
export type UpdateQueryBody = Partial<CreateQueryBody>;

export async function updateVisibilityQuery(
  id: string,
  body: UpdateQueryBody,
): Promise<VisibilityQueryDTO> {
  return request<VisibilityQueryDTO>(
    `/api/visibility/queries/${id}`,
    jsonInit('PATCH', body),
  );
}

// ── 질문 삭제 (DELETE /api/visibility/queries/[id]) ───────────────
export async function deleteVisibilityQuery(
  id: string,
): Promise<{ id: string; deleted: true }> {
  return request<{ id: string; deleted: true }>(`/api/visibility/queries/${id}`, {
    method: 'DELETE',
  });
}

// ── 즉시 캡처 (POST /api/visibility/snapshot) ─────────────────────
export interface SnapshotResultItem {
  engine: EngineId;
  status: SnapshotStatus;
  snapshotId?: string;
  failReason?: string;
}

export async function captureSnapshot(
  queryId: string,
  engines?: EngineId[],
): Promise<{ results: SnapshotResultItem[] }> {
  const payload: { queryId: string; engines?: EngineId[] } = { queryId };
  if (engines && engines.length) payload.engines = engines;
  return request<{ results: SnapshotResultItem[] }>(
    '/api/visibility/snapshot',
    jsonInit('POST', payload),
  );
}

// ── 도메인 (GET·POST /api/domains) ────────────────────────────────
export const DOMAIN_LIST_LIMIT = 100;
export async function listDomains(limit = DOMAIN_LIST_LIMIT): Promise<DomainDTO[]> {
  return request<DomainDTO[]>(`/api/domains?limit=${limit}`);
}
/** 목록 상한 밖 도메인 한 개(소유자 범위). 없으면 null */
export async function findDomain(id: string): Promise<DomainDTO | null> {
  return (await request<DomainDTO[]>(`/api/domains?limit=1&id=${encodeURIComponent(id)}`))[0] ?? null;
}

export interface CreateDomainBody {
  url: string;
  market?: Market;
  businessType?: string;
}

export async function createDomain(body: CreateDomainBody): Promise<DomainDTO> {
  return request<DomainDTO>('/api/domains', jsonInit('POST', body));
}
