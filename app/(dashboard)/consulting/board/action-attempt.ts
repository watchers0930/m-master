// app/(dashboard)/consulting/board/action-attempt.ts
// 승인 실행 시도(항목·작업·미리보기 해시·멱등키)를 결과가 확정될 때까지 보관한다(리뷰 HIGH — 멱등키 유실 중복 실행).
// 대화상자를 닫았다 열거나 새로고침·다른 탭에서도 같은 승인은 같은 키로 보내야, 응답이 유실된 요청을 서버가 같은 기록으로 돌려준다.
// localStorage(탭 간 공유) 우선, 막힌 환경(프라이빗 모드 등)은 메모리로 대체한다 — 이 경우 새로고침 보호는 없다.
'use client';

import type { ActionType, BoardItemKey } from '@/types/board';

export interface ActionAttempt {
  previewHash: string;
  idempotencyKey: string;
  createdAt: number;
}

const PREFIX = 'minteq:board-attempt:';
// 서버 기록은 (소유자, 멱등키)로 계속 남아 오래된 키로도 결과를 확인할 수 있다. 버려진 항목이 쌓이지 않게만 만료시킨다.
const TTL_MS = 7 * 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const memory = new Map<string, string>();

const storageKey = (itemKey: BoardItemKey, actionType: ActionType) => `${PREFIX}${actionType}:${itemKey}`;

function getRaw(k: string): string | null {
  if (typeof window === 'undefined') return memory.get(k) ?? null;
  try {
    return window.localStorage.getItem(k);
  } catch {
    return memory.get(k) ?? null;
  }
}

function setRaw(k: string, v: string | null): void {
  if (v === null) memory.delete(k);
  else memory.set(k, v); // 저장소가 쓰기 도중 막혀도(용량 초과 등) 이 탭에서는 같은 키를 유지한다
  if (typeof window === 'undefined') return;
  try {
    if (v === null) window.localStorage.removeItem(k);
    else window.localStorage.setItem(k, v);
  } catch {
    /* 메모리 사본으로 대체 */
  }
}

function parse(raw: string | null): ActionAttempt | null {
  if (!raw) return null;
  try {
    const a = JSON.parse(raw) as Partial<ActionAttempt>;
    if (typeof a.previewHash !== 'string' || a.previewHash.length === 0 || a.previewHash.length > 128) return null;
    if (typeof a.idempotencyKey !== 'string' || !UUID.test(a.idempotencyKey)) return null;
    if (typeof a.createdAt !== 'number' || !Number.isFinite(a.createdAt)) return null;
    return { previewHash: a.previewHash, idempotencyKey: a.idempotencyKey, createdAt: a.createdAt };
  } catch {
    return null;
  }
}

/** 결과가 확정되지 않은 시도. 손상·만료된 값은 지우고 null. */
export function readAttempt(itemKey: BoardItemKey, actionType: ActionType): ActionAttempt | null {
  const k = storageKey(itemKey, actionType);
  const raw = getRaw(k);
  const a = parse(raw);
  if (raw && (!a || Date.now() - a.createdAt > TTL_MS)) {
    setRaw(k, null);
    return null;
  }
  return a;
}

/** 이 해시로 보낼 시도를 돌려준다. 같은 해시면 기존 키를 재사용하고, 미확정 시도가 없으면 새 키를 만들어 **보내기 전에** 저장한다.
 *  다른 해시의 미확정 시도가 남아 있으면 null — 그 결과를 먼저 확인해야 한다(새 키로 보내면 중복 실행될 수 있다).
 *  저장 직후 다시 읽어 다른 탭이 동시에 쓴 키가 이겼으면 null(이 키로 보내지 않는다). 탭 간 전파가 늦으면 이 확인을 빠져나갈 수 있어
 *  fresh(이번에 새로 만든 키)를 함께 돌려준다 — 호출부는 action_in_progress 를 받은 새 키를 정리한다. */
export function beginAttempt(
  itemKey: BoardItemKey,
  actionType: ActionType,
  previewHash: string,
): { attempt: ActionAttempt; fresh: boolean } | null {
  const prev = readAttempt(itemKey, actionType);
  if (prev) return prev.previewHash === previewHash ? { attempt: prev, fresh: false } : null;
  const next: ActionAttempt = { previewHash, idempotencyKey: crypto.randomUUID(), createdAt: Date.now() };
  setRaw(storageKey(itemKey, actionType), JSON.stringify(next));
  const won = readAttempt(itemKey, actionType);
  return won && won.idempotencyKey === next.idempotencyKey ? { attempt: next, fresh: true } : null;
}

/** 다른 탭이 시도를 만들거나 지우면 알린다(storage 이벤트는 다른 탭의 변경에만 온다). */
export function subscribeAttempt(itemKey: BoardItemKey, actionType: ActionType, onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const k = storageKey(itemKey, actionType);
  const handler = (e: StorageEvent) => { if (e.key === null || e.key === k) onChange(); };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
}

/** 서버가 이 키의 결과를 확정했거나 사용자가 명시적으로 버릴 때만 지운다. 다른 탭이 그 사이 새 시도를 만들었으면 건드리지 않는다. */
export function settleAttempt(itemKey: BoardItemKey, actionType: ActionType, idempotencyKey: string): void {
  const cur = readAttempt(itemKey, actionType);
  if (cur && cur.idempotencyKey === idempotencyKey) setRaw(storageKey(itemKey, actionType), null);
}
