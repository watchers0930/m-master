// app/(dashboard)/consulting/board/api.ts
// 실행 보드 API 래퍼 (프론트 → /api/consulting/board). minteq 설계 §3.1~§3.4 계약을 그대로 호출만 한다.
// 소유권·근거 재조회·previewHash 재계산·멱등·잠금·비용 견적은 전부 서버 책임.
// envelope: 성공 { data: T } / 실패 { error: { code, message, ...details } } (jsonError 가 details 를 error 에 펼친다).

import type { ActionPreview, ActionRecord, ActionType, BoardItemKey, BoardPage } from '@/types/board';
import type { BoardSection } from './constants';

/** 서버 에러 code·상세(preview_changed 의 새 미리보기, action_unavailable 의 reason)를 보존한다. */
export class BoardApiError extends Error {
  code: string;
  status: number;
  details: Record<string, unknown>;
  constructor(status: number, code: string, message: string, details: Record<string, unknown>) {
    super(message);
    this.name = 'BoardApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
  /** 409 preview_changed 에 동봉된 서버 재계산 미리보기(형태가 맞을 때만) */
  get changedPreview(): ActionPreview | null {
    const nested = this.details.details as Record<string, unknown> | undefined;
    const p = (this.details.preview ?? nested?.preview) as ActionPreview | undefined;
    return p && typeof p === 'object' && typeof p.previewHash === 'string' ? p : null;
  }
  /** 409 action_unavailable 사유 */
  get reason(): string | null {
    const nested = this.details.details as Record<string, unknown> | undefined;
    const r = this.details.reason ?? nested?.reason;
    return typeof r === 'string' ? r : null;
  }
}

async function request<T>(url: string, init?: RequestInit, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, signal ? { ...init, signal } : init);
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* 본문 없음/비JSON — 아래에서 status 로 처리 */
  }
  const body = (json ?? {}) as { data?: T; error?: { code?: string; message?: string } & Record<string, unknown> };
  if (!res.ok || body.error) {
    const { code, message, ...details } = body.error ?? {};
    throw new BoardApiError(res.status, code ?? 'unknown', message ?? `요청 실패 (HTTP ${res.status})`, details);
  }
  return body.data as T;
}

// ── 보드 목록 (GET /api/consulting/board) — 무과금, 외부 호출 없음 ──
export interface BoardQuery {
  section: BoardSection;
  domainId?: string; // section=domain 일 때 필수(서버 검증)
  cursor?: string;
  limit?: number; // 1..50
}

export async function getBoard(q: BoardQuery, signal?: AbortSignal): Promise<BoardPage> {
  const qs = new URLSearchParams({ section: q.section });
  if (q.domainId) qs.set('domainId', q.domainId);
  if (q.cursor) qs.set('cursor', q.cursor);
  if (q.limit) qs.set('limit', String(q.limit));
  return request<BoardPage>(`/api/consulting/board?${qs.toString()}`, undefined, signal);
}

// ── 실행 미리보기 (GET /api/consulting/board/preview) — 외부 쓰기·유료 호출 없음 ──
export async function getPreview(itemKey: BoardItemKey, actionType: ActionType, signal?: AbortSignal): Promise<ActionPreview> {
  const qs = new URLSearchParams({ itemKey, actionType });
  return request<ActionPreview>(`/api/consulting/board/preview?${qs.toString()}`, undefined, signal);
}

// ── 승인·실행 (POST /api/consulting/board/actions) — 201 신규 / 200 같은 멱등키 재요청 ──
export interface BoardActionBody {
  itemKey: BoardItemKey;
  actionType: ActionType;
  previewHash: string; // 승인한 미리보기의 해시(서버가 재계산해 대조)
  idempotencyKey: string; // 클라이언트 생성 UUID
  confirm: true;
}

export async function executeAction(body: BoardActionBody): Promise<ActionRecord> {
  return request<ActionRecord>('/api/consulting/board/actions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

// ── 실행 기록 (GET /api/consulting/board/actions) — domainId·itemKey 중 하나 이상 필수 ──
export interface ActionListQuery {
  domainId?: string;
  itemKey?: BoardItemKey;
  cursor?: string;
  limit?: number;
}

export async function listActions(q: ActionListQuery, signal?: AbortSignal): Promise<{ items: ActionRecord[]; nextCursor: string | null }> {
  const qs = new URLSearchParams();
  if (q.domainId) qs.set('domainId', q.domainId);
  if (q.itemKey) qs.set('itemKey', q.itemKey);
  if (q.cursor) qs.set('cursor', q.cursor);
  if (q.limit) qs.set('limit', String(q.limit));
  return request<{ items: ActionRecord[]; nextCursor: string | null }>(`/api/consulting/board/actions?${qs.toString()}`, undefined, signal);
}
