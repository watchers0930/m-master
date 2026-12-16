// app/(dashboard)/consulting/board/hooks/use-board-action.ts
// 실행 미리보기 조회 → 승인 실행 상태(minteq 설계 §3.2·§3.3). 표시 마크업은 담지 않는다.
// - 미리보기: 대화상자가 열린 동안만 조회, 캐시 재사용 금지(근거가 바뀌었을 수 있음).
// - 멱등키: (항목·작업)마다 결과가 확정될 때까지 해시·키를 보관한다(../action-attempt). 대화상자 재진입·새로고침·다른 탭에서도
//   같은 시도는 같은 키 → 서버가 같은 기록을 돌려준다(응답 유실 뒤 중복 실행 방지).
// - 확정(키 삭제)은 서버가 '이 키'에 대해 답한 경우만: executed·failed 기록(2xx), preview_changed(키 조회 뒤 해시 불일치 — 실행 없음),
//   idempotency_mismatch(이 키는 다른 내용에 쓰였다 — 이 시도는 실행된 적 없음), 그리고 '이번에 새로 만든 키'의 action_in_progress
//   (이 키로는 기록이 없고 다른 키가 실행 중 — 동시 탭 경합의 잔여 키 제거. 재사용 키는 다른 탭이 같은 키로 실행 중일 수 있어 유지).
//   그 밖의 오류(네트워크·5xx·검증·출처·속도 제한 등)는 키 조회 전에 나왔을 수 있어 이전 시도의 결과를 알려 주지 않는다 → 키 유지.
//   executing·uncertain 기록도 유지.
// - 미확정 시도가 있으면 새 승인 대신 결과 확인(recheck)만 한다 — 저장된 키·해시 그대로 다시 보낸다. 서버에 기록이 있으면 그 기록,
//   요청이 닿지 않았으면 같은 해시면 그때 실행되고(승인한 그 요청), 다르면 preview_changed(실행 없음).
// - 결과 확인 뒤에도 확정되지 않으면 사용자가 실행 기록을 보고 명시적으로 버릴 수 있다(discard) — 영구 잠금 방지.
// - 409 preview_changed: 서버가 보낸 새 미리보기로 바꾸고 다시 승인받는다(자동 재실행 없음).
'use client';

import { useCallback, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ActionRecord, ActionType, BoardItemKey } from '@/types/board';
import { BoardApiError, executeAction, getPreview } from '../api';
import { beginAttempt, readAttempt, settleAttempt, subscribeAttempt, type ActionAttempt } from '../action-attempt';

const previewKey = (itemKey: BoardItemKey, actionType: ActionType) => ['board', 'preview', itemKey, actionType] as const;

/** 새 승인을 보낼 수 없을 때(미확정 시도가 있거나 다른 탭이 동시에 시작함) */
export class PendingAttemptError extends Error {
  constructor() {
    super('결과를 확인하지 못한 이전 승인 요청이 있습니다. 먼저 이전 요청의 결과를 확인하세요.');
    this.name = 'PendingAttemptError';
  }
}

/** 결과 확인을 누른 사이 다른 탭에서 이미 확정·정리됨 — 새 키로 보내지 않는다 */
export class AttemptGoneError extends Error {
  constructor() {
    super('이 요청의 결과는 다른 화면에서 이미 확인됐습니다. 실행 기록을 확인한 뒤 필요하면 다시 승인하세요.');
    this.name = 'AttemptGoneError';
  }
}

const SETTLING_CODES = new Set(['preview_changed', 'idempotency_mismatch']);
const isSettledRecord = (r: ActionRecord) => r.status === 'executed' || r.status === 'failed';

export type ActionSend = { kind: 'approve'; previewHash: string } | { kind: 'recheck' };

export function useBoardAction(itemKey: BoardItemKey, actionType: ActionType, open: boolean) {
  const qc = useQueryClient();
  const preview = useQuery({
    queryKey: previewKey(itemKey, actionType),
    queryFn: ({ signal }) => getPreview(itemKey, actionType, signal),
    enabled: open,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false, // 승인 검토 중 화면이 바뀌지 않게 — 바뀐 근거는 실행 시 서버가 409로 알린다
  });

  // 미확정 시도(화면 표시용). 보낼 때는 항상 저장소를 다시 읽는다 — 다른 탭이 바꿨을 수 있다.
  const [pending, setPending] = useState<ActionAttempt | null>(() => readAttempt(itemKey, actionType));
  const refreshPending = useCallback(() => setPending(readAttempt(itemKey, actionType)), [itemKey, actionType]);
  useEffect(() => subscribeAttempt(itemKey, actionType, refreshPending), [itemKey, actionType, refreshPending]);

  const execute = useMutation<ActionRecord, Error, ActionSend>({
    mutationFn: async (send) => {
      const begun = send.kind === 'approve' ? beginAttempt(itemKey, actionType, send.previewHash) : null;
      const a = send.kind === 'approve' ? begun?.attempt ?? null : readAttempt(itemKey, actionType);
      const fresh = !!begun?.fresh;
      refreshPending();
      if (!a) throw send.kind === 'approve' ? new PendingAttemptError() : new AttemptGoneError();
      try {
        const record = await executeAction({ itemKey, actionType, previewHash: a.previewHash, idempotencyKey: a.idempotencyKey, confirm: true });
        if (isSettledRecord(record)) settleAttempt(itemKey, actionType, a.idempotencyKey);
        return record;
      } catch (err) {
        const settles = err instanceof BoardApiError && (SETTLING_CODES.has(err.code) || (fresh && err.code === 'action_in_progress'));
        if (settles) settleAttempt(itemKey, actionType, a.idempotencyKey);
        throw err;
      } finally {
        refreshPending();
      }
    },
    onError: (err) => {
      if (err instanceof BoardApiError && err.code === 'preview_changed' && err.changedPreview) {
        qc.setQueryData(previewKey(itemKey, actionType), err.changedPreview);
      }
    },
    // 성공·실패 모두 근거·실행 기록이 바뀌었을 수 있다 — 단, 검토 중인 미리보기는 위에서 직접 갱신한다.
    onSettled: () => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === 'board' && q.queryKey[1] !== 'preview' }),
  });

  /** 사용자가 결과를 확인한 그 키만 버린다(다른 탭이 만든 새 시도는 건드리지 않는다). 이후 새 승인은 새 키. */
  const discard = (idempotencyKey: string) => {
    settleAttempt(itemKey, actionType, idempotencyKey);
    refreshPending();
    execute.reset();
  };

  return { preview, execute, pending, discard };
}
