// app/(dashboard)/consulting/components/LatestAttemptBanner.tsx
// 최신 시도가 완료되지 않았을 때의 알림 띠. 기본 표시는 최신 완료 리포트이므로, 이후 실패·미확정 시도를 여기서 알린다.
'use client';

import type { ConsultingReportSummaryDTO } from '../types';
import { STATUS_META } from '../constants';
import { failureGuide } from '../failure-guide';
import { costText, reportTime } from '../weekly-text';

interface Props {
  attempt: ConsultingReportSummaryDTO | null;
  activeId: string | null;
  onSelect: (id: string) => void;
}

export function LatestAttemptBanner({ attempt, activeId, onSelect }: Props) {
  if (!attempt || attempt.status === 'completed') return null;
  const meta = STATUS_META[attempt.status];
  return (
    <div className="card print-keep" role="status" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, padding: '12px 16px' }}>
      <div style={{ flex: '1 1 260px', minWidth: 0 }}>
        <p style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--sub)' }}>
          <strong style={{ color: 'var(--text)' }}>최신 시도</strong>
          <span style={{ fontWeight: 700, color: meta.color, background: meta.bg, borderRadius: 5, padding: '2px 7px' }}>{meta.label}</span>
          <span>{reportTime(attempt)}</span>
          {attempt.cost.state !== 'pending' && <span>비용 {costText(attempt.cost)}</span>}
        </p>
        <p style={{ fontSize: 12, color: 'var(--text)', lineHeight: 1.6, marginTop: 4 }}>{failureGuide(attempt.status, attempt.failCode)}</p>
      </div>
      {attempt.id !== activeId && (
        <button type="button" className="btn btn-ghost" onClick={() => onSelect(attempt.id)}>자세히 보기</button>
      )}
    </div>
  );
}
