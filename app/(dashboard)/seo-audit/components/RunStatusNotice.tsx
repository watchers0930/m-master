// app/(dashboard)/seo-audit/components/RunStatusNotice.tsx
// 요약 바로 아래 한 줄 알림 — 진행 중인 진단이 있거나 진단 조회에 실패했을 때만 보인다.
'use client';

import type { SeoAuditDTO } from '@/types/seo';
import { SCOPE_LABELS, formatDateTime } from '../constants';
import { SECTION_IDS, focusSection } from '../hooks/use-run-section';

interface Props {
  audit: SeoAuditDTO | null;
  /** 진행 상태 또는 이력 조회 실패 문구 */
  error: string | null;
}

export function RunStatusNotice({ audit, error }: Props) {
  const running = audit?.status === 'pending';
  if (!error && !running) return null;
  const text = error
    ? `진단 상태를 불러오지 못했습니다 — ${error}`
    : `진행 중인 작업이 있습니다(${SCOPE_LABELS[audit!.scope]} · 시작 ${formatDateTime(audit!.createdAt)}). 위 결과에는 아직 반영되지 않았을 수 있습니다.`;
  return (
    <div
      role={error ? 'alert' : 'status'}
      style={{
        display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 12px', padding: '10px 14px', borderRadius: 8, fontSize: 12,
        color: error ? '#b91c1c' : 'var(--amber-700)', background: error ? '#fee2e2' : 'var(--amber-100)',
      }}
    >
      <span>{text}</span>
      <button type="button" className="seo-link" onClick={() => focusSection(SECTION_IDS.status)}>진행 상태로 이동</button>
    </div>
  );
}
