// app/(dashboard)/consulting/board/components/ActionApprovalDialog.tsx
// 실행 승인 대화상자(minteq 설계 §3.2·§3.3·F4): 서버 미리보기의 대상·정확한 변경·비용·외부 쓰기·후속 절차를 모두 보이고,
// 확인 체크 후에만 승인(confirm: true + previewHash)을 보낸다. 미리보기가 바뀌면(409 preview_changed) 체크를 풀고 다시 승인받는다.
// 네이티브 <dialog>(showModal)로 포커스 가두기·Esc·배경 차단을 브라우저에 맡긴다. 실행 중에는 닫지 않는다.
// 결과가 확정되지 않은 이전 승인(응답 유실·진행 중·불확실)이 남아 있으면 새 승인을 막고 같은 키로 결과부터 확인한다.
// 결과 확인을 한 번 한 뒤에도 확정되지 않으면, 실행 기록을 보고 이전 요청을 명시적으로 버릴 수 있다(영구 잠금 방지).
'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { ActionPreview, ActionType, BoardItemKey } from '@/types/board';
import { BoardApiError } from '../api';
import { AttemptGoneError, PendingAttemptError, useBoardAction } from '../hooks/use-board-action';
import { ACTION_LABELS, COST_KIND_LABELS, EXECUTION_STATUS_META, formatDateTime, resultLink } from '../constants';
import { SettingDiff } from './SettingDiff';
import { formatKrw } from '@/lib/utils/krw';

interface Props {
  itemKey: BoardItemKey;
  itemTitle: string;
  actionType: ActionType;
  domainId: string | null;
  onClose: () => void;
}

const box = { border: '1px solid var(--border2)', borderRadius: 8, padding: 10, display: 'grid', gap: 4 } as const;
const p12 = { fontSize: 12, margin: 0, lineHeight: 1.5 } as const;

function previewErrorText(err: Error): string {
  if (!(err instanceof BoardApiError)) return err.message;
  if (err.code === 'action_unavailable') return `지금은 실행할 수 없습니다: ${err.reason ?? err.message}`;
  if (err.code === 'rate_limited') return `검증된 단가가 없어 비용을 확인할 수 없습니다. 비용을 확인하기 전에는 실행하지 않습니다. (${err.message})`;
  if (err.status === 404) return '대상을 찾을 수 없습니다. 목록을 새로 고쳐 주세요.';
  return err.message;
}

function executeErrorText(err: Error, recheck: boolean): string {
  if (err instanceof PendingAttemptError || err instanceof AttemptGoneError) return err.message;
  if (!(err instanceof BoardApiError)) return `${err.message} — 같은 승인으로 다시 보내면 중복 실행 없이 결과를 확인합니다.`;
  if (err.code === 'idempotency_mismatch') return '이 요청 키가 다른 내용에 이미 쓰여 이 승인은 실행되지 않았습니다. 실행 기록을 확인한 뒤 다시 승인하세요.';
  if (err.code === 'preview_changed' && recheck) return '이전 승인 요청은 서버에 닿지 않아 실행되지 않았습니다. 바뀐 내용을 확인하고 다시 승인하세요.';
  if (err.code === 'preview_changed') return '승인하는 사이 근거나 제안이 바뀌었습니다. 바뀐 내용을 다시 확인하고 승인하세요.';
  if (err.code === 'action_in_progress') return '같은 항목의 실행이 이미 진행 중입니다. 잠시 뒤 실행 기록을 확인하세요.';
  if (err.code === 'ads_paused') return '광고 실행이 꺼져 있어 실행하지 않았습니다.';
  return `${err.message}${err.code !== 'unknown' ? ` (${err.code})` : ''}`;
}

function CostBlock({ cost }: { cost: ActionPreview['cost'] }) {
  const amount = cost.kind === 'none'
    ? '비용 없음'
    : cost.estimateKrw === null
      ? `비용 미확인${cost.unknownReason ? ` — ${cost.unknownReason}` : ''}`
      : `약 ${formatKrw(cost.estimateKrw)}`;
  return (
    <div style={box}>
      <strong style={{ fontSize: 12.5 }}>비용 · {COST_KIND_LABELS[cost.kind]}</strong>
      <p style={{ ...p12, color: cost.kind !== 'none' && cost.estimateKrw === null ? 'var(--amber-700)' : 'var(--text)' }}>{amount}</p>
      {cost.basis && <p style={{ ...p12, color: 'var(--sub)' }}>산정 기준: {cost.basis}</p>}
      <p style={{ ...p12, color: 'var(--sub)' }}>견적 시각 {formatDateTime(cost.quotedAt)}</p>
    </div>
  );
}

export function ActionApprovalDialog({ itemKey, itemTitle, actionType, domainId, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const { preview, execute, pending, discard } = useBoardAction(itemKey, actionType, true);
  const [ackedHash, setAckedHash] = useState<string | null>(null);
  const [rechecking, setRechecking] = useState(false); // 마지막 전송이 이전 요청 결과 확인이었는가(오류 문구용)
  const [recheckedKey, setRecheckedKey] = useState<string | null>(null); // 결과 확인 응답을 받은 시도의 키 — 버리기는 그 키에만
  const p = preview.data ?? null;
  const acked = !!p && ackedHash === p.previewHash; // 미리보기 해시가 바뀌면 확인이 자동으로 풀린다
  const record = execute.data ?? null;
  const busy = execute.isPending;
  const settled = !!record && (record.status === 'executed' || record.status === 'failed');
  // 미확정 시도가 남아 있으면(받은 기록이 executing·uncertain 이어도) 새 승인 대신 결과 확인만 허용
  const blocked = !!pending && !settled;
  const canDiscard = blocked && !!pending && recheckedKey === pending.idempotencyKey && !busy;
  // 결과 확인은 저장된 승인을 그대로 다시 보낸다 — 서버에 닿은 적이 없고 내용이 같으면 '지금 실행'된다.
  // 그래서 미리보기(대상·비용)를 받아 둔 상태에서만 보내고, 내용이 같으면 실행 승인 체크를 다시 받는다.
  const mayExecute = !!pending && !!p && pending.previewHash === p.previewHash;
  const canRecheck = blocked && !!p && (!mayExecute || acked) && !busy;

  // 정리 함수에서 close() 하지 않는다 — StrictMode 이중 실행 때 close 이벤트가 onClose 를 불러 바로 닫힌다.
  // 언마운트되면 요소가 DOM 에서 빠지며 모달도 함께 사라진다.
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  const approve = () => {
    if (!p || !acked || busy || record || blocked) return;
    setRechecking(false);
    execute.mutate({ kind: 'approve', previewHash: p.previewHash });
  };
  const recheck = () => {
    if (!canRecheck || !pending) return;
    const key = pending.idempotencyKey;
    setRechecking(true);
    execute.mutate({ kind: 'recheck' }, { onSettled: () => setRecheckedKey(key) });
  };
  const drop = () => {
    if (!canDiscard || !pending) return;
    if (!window.confirm('이전 요청이 이미 실행됐을 수 있습니다. 실행 기록에서 결과를 확인했을 때만 버리세요.\n버리면 다음 승인은 새 요청으로 실행됩니다. 버릴까요?')) return;
    setAckedHash(null);
    setRecheckedKey(null);
    discard(pending.idempotencyKey);
  };
  const link = record ? resultLink(record.resultRef, domainId) : null;

  return (
    <dialog
      ref={ref}
      aria-labelledby="board-approve-title"
      onCancel={(e) => { if (busy) e.preventDefault(); }}
      onClose={onClose}
      className="card"
      style={{ width: '100%', maxWidth: 560, maxHeight: '90vh', overflowY: 'auto', padding: 0, border: 'none' }}
    >
      <div className="card-head">
        <span className="card-title" id="board-approve-title">{ACTION_LABELS[actionType]} — 승인</span>
        <button type="button" aria-label="닫기" disabled={busy} onClick={() => ref.current?.close()} style={{ marginLeft: 'auto', background: 'none', border: 'none', color: 'var(--sub)', fontSize: 18, lineHeight: 1, cursor: busy ? 'not-allowed' : 'pointer' }}>×</button>
      </div>

      <div style={{ padding: 16, display: 'grid', gap: 12 }}>
        <p style={{ ...p12, color: 'var(--sub)' }}>항목: {itemTitle}</p>

        {preview.isPending && <p style={{ ...p12, color: 'var(--sub)' }}>서버에서 실행 내용과 비용을 계산하는 중…</p>}
        {preview.isError && <p role="alert" style={{ ...p12, color: '#dc2626' }}>{previewErrorText(preview.error)}</p>}

        {blocked && pending && !record && (
          <div role="status" style={{ ...box, borderColor: 'var(--amber-700)' }}>
            <strong style={{ fontSize: 12.5, color: 'var(--amber-700)' }}>결과가 확정되지 않은 이전 승인 요청이 있습니다</strong>
            <p style={{ ...p12, color: 'var(--sub)' }}>
              {formatDateTime(new Date(pending.createdAt).toISOString())}에 승인한 요청입니다. 새로 승인하기 전에 같은 요청으로 결과를 확인합니다 —
              이미 실행됐다면 그 기록을 보여 주고(중복 실행 없음), 그사이 내용이 바뀌었다면 실행하지 않고 다시 승인받습니다.
              {mayExecute && ' 요청이 서버에 닿지 않았다면 아래 내용 그대로 지금 실행됩니다.'}
              {!p && ' 실행 내용(미리보기)을 불러온 뒤에 확인할 수 있습니다.'}
            </p>
          </div>
        )}

        {p && (
          <>
            <div style={box}>
              <strong style={{ fontSize: 12.5 }}>대상</strong>
              <p style={p12}>{p.target.label}</p>
            </div>
            <SettingDiff rows={p.changes} title="정확한 변경" proposedLabel="변경 후" />
            <CostBlock cost={p.cost} />
            <div style={box}>
              <strong style={{ fontSize: 12.5 }}>외부 반영</strong>
              <p style={{ ...p12, color: p.externalWrite ? 'var(--amber-700)' : 'var(--text)' }}>
                {p.externalWrite ? '네이버·진단 공급자에 쓰거나 유료로 호출합니다.' : '외부 서비스에 쓰지 않습니다.'}
              </p>
              {p.followUp && <p style={{ ...p12, color: 'var(--sub)' }}>후속 절차: {p.followUp}</p>}
            </div>

            {!record && (!blocked || mayExecute) && (
              <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5 }}>
                <input type="checkbox" checked={acked} disabled={busy} onChange={(e) => setAckedHash(e.target.checked ? p.previewHash : null)} />
                {blocked
                  ? '이전 요청이 아직 실행되지 않았다면 위 대상·변경·비용대로 지금 실행되는 것을 확인했습니다.'
                  : '위 대상·변경·비용·후속 절차를 확인했고 이대로 실행을 승인합니다.'}
              </label>
            )}
          </>
        )}

        {execute.isError && <p role="alert" style={{ ...p12, color: '#dc2626' }}>{executeErrorText(execute.error, rechecking)}</p>}

        {record && (
          <div role="status" style={{ ...box, borderColor: EXECUTION_STATUS_META[record.status].color }}>
            <strong style={{ fontSize: 12.5, color: EXECUTION_STATUS_META[record.status].color }}>{EXECUTION_STATUS_META[record.status].label}</strong>
            {record.failCode && <p style={{ ...p12, color: '#dc2626' }}>실패 코드: {record.failCode}</p>}
            {record.status === 'uncertain' && <p style={{ ...p12, color: 'var(--sub)' }}>결과를 확정하지 못했습니다. 다시 실행하지 말고 실행 기록에서 확인하세요.</p>}
            {record.status === 'executing' && <p style={{ ...p12, color: 'var(--sub)' }}>아직 실행 중입니다. 잠시 뒤 결과를 다시 확인하세요.</p>}
            {link && <Link href={link.href} style={{ fontSize: 12, color: 'var(--blue-400)' }}>{link.label}</Link>}
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => ref.current?.close()}>{record || blocked ? '닫기' : '취소'}</button>
          {canDiscard && (
            <button type="button" className="btn btn-ghost" onClick={drop}>이전 요청 버리기</button>
          )}
          {blocked && (
            <button type="button" className="btn btn-primary" disabled={!canRecheck} onClick={recheck}>
              {busy ? '확인 중…' : '결과 다시 확인'}
            </button>
          )}
          {!record && !blocked && (
            <button type="button" className="btn btn-primary" disabled={!acked || busy} onClick={approve}>
              {busy ? '실행 중…' : '승인하고 실행'}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
