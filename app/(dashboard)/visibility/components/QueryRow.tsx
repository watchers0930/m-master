// app/(dashboard)/visibility/components/QueryRow.tsx
// 추적 질문 한 줄: 설정 요약, 동작 버튼, 수집 비용 안내, 직전 수집 결과. 상태와 요청은 QueryManager 가 소유한다.
'use client';

import type { VisibilityQueryDTO } from '@/types/visibility';
import type { EngineCost } from '@/types/visibility-overview';
import { formatKstDate } from '@/lib/utils/kst';
import type { SnapshotResultItem } from '../api';
import { ENGINE_LABELS, FREQUENCY_LABELS, STATUS_META } from '../constants';
import { CaptureCostNote } from './CaptureCostNote';

export type RowAction = 'capture' | 'toggle' | 'delete';
export const WRITE_GATE_TITLE = 'Starter 플랜부터 사용할 수 있습니다';

interface Props {
  q: VisibilityQueryDTO;
  engineCosts: EngineCost[] | null;
  canWrite: boolean;
  /** 진행 중인 동작. 있으면 이 줄의 모든 버튼을 잠근다 */
  action: RowAction | undefined;
  results: SnapshotResultItem[] | undefined;
  message: string | undefined;
  onCapture: () => void;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

const pad = { padding: '5px 9px' } as const;

export function QueryRow({ q, engineCosts, canWrite, action, results, message, onCapture, onToggle, onEdit, onDelete }: Props) {
  const busy = !!action;
  const reactivateGated = !q.active && !canWrite;
  return (
    <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border2)' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 10 }}>
        <div style={{ flex: '1 1 260px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text)' }}>{q.query}</span>
            {!q.active && <span className="vis-tag">비활성</span>}
          </div>
          <p style={{ fontSize: 12, color: 'var(--sub)', marginTop: 5 }}>
            {q.market} · {FREQUENCY_LABELS[q.frequency]} · {q.engines.map((e) => ENGINE_LABELS[e] ?? e).join(', ')} · 최근 수집 {q.lastCapturedAt ? formatKstDate(q.lastCapturedAt) : '없음'}
          </p>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 6 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <button type="button" className="btn btn-teal" style={{ ...pad, opacity: canWrite ? 1 : 0.5 }} disabled={busy || !canWrite} title={canWrite ? undefined : WRITE_GATE_TITLE} onClick={onCapture}>
              {action === 'capture' ? '수집 중…' : '즉시 수집'}
            </button>
            <button type="button" className="btn btn-ghost" style={{ ...pad, opacity: reactivateGated ? 0.5 : 1 }} disabled={busy || reactivateGated} title={reactivateGated ? WRITE_GATE_TITLE : undefined} onClick={onToggle}>
              {action === 'toggle' ? '처리 중…' : q.active ? '비활성' : '재활성'}
            </button>
            <button type="button" className="btn btn-ghost" style={pad} disabled={busy} onClick={onEdit}>수정</button>
            <button type="button" className="btn btn-ghost" style={{ ...pad, color: '#dc2626' }} disabled={busy} onClick={onDelete}>
              {action === 'delete' ? '삭제 중…' : '삭제'}
            </button>
          </div>
          <CaptureCostNote query={q} engineCosts={engineCosts} />
        </div>
      </div>

      {results && (
        <div role="status" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
          {results.map((r) => {
            const meta = STATUS_META[r.status];
            return (
              <span key={r.engine} title={r.failReason} style={{ fontSize: 12, fontWeight: 600, color: meta.color, background: meta.bg, borderRadius: 5, padding: '2px 7px' }}>
                {ENGINE_LABELS[r.engine]} · {meta.label}
              </span>
            );
          })}
        </div>
      )}
      {message && <p role="alert" style={{ fontSize: 12, color: '#dc2626', marginTop: 6 }}>{message}</p>}
    </div>
  );
}
