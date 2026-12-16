// app/(dashboard)/consulting/board/components/EvidencePanel.tsx
// 보드 항목의 근거 목록(출처·대상·관측 시각·상태·요약·값). 서버가 만든 문구를 텍스트로만 보인다(XSS — 설계 §6).
// '연결 안 됨'·'미확인'을 0이나 성공으로 바꾸지 않는다.
'use client';

import type { Evidence } from '@/types/board';
import { EVIDENCE_SOURCE_LABELS, EVIDENCE_STATE_META, formatDateTime, formatValue } from '../constants';

function EvidenceRow({ e }: { e: Evidence }) {
  const meta = EVIDENCE_STATE_META[e.state];
  const values = Object.entries(e.values ?? {}).slice(0, 12);
  return (
    <li style={{ display: 'flex', flexDirection: 'column', gap: 3, padding: '8px 0', borderTop: '1px solid var(--border2)' }}>
      <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, fontSize: 12 }}>
        <span style={{ fontWeight: 700, color: meta.color, background: meta.bg, borderRadius: 4, padding: '1px 6px' }}>{meta.label}</span>
        <strong style={{ color: 'var(--text)' }}>{EVIDENCE_SOURCE_LABELS[e.source]}</strong>
        <span style={{ color: 'var(--sub)', wordBreak: 'break-all' }}>{e.target}</span>
        <span style={{ color: 'var(--sub)', marginLeft: 'auto' }}>{formatDateTime(e.observedAt)}</span>
      </span>
      <span style={{ fontSize: 12, color: 'var(--text)' }}>{e.summary}</span>
      {values.length > 0 && (
        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {values.map(([k, v]) => (
            <span key={k} style={{ fontSize: 11, color: 'var(--sub)', background: 'var(--n100)', borderRadius: 4, padding: '1px 6px', wordBreak: 'break-all' }}>
              {k}: {formatValue(v)}
            </span>
          ))}
        </span>
      )}
    </li>
  );
}

export function EvidencePanel({ evidence }: { evidence: Evidence[] }) {
  if (evidence.length === 0) {
    return <p style={{ fontSize: 12, color: 'var(--sub)', margin: 0 }}>근거 없음 — 판단할 관측이 아직 없습니다.</p>;
  }
  return (
    <div>
      <p style={{ fontSize: 12, color: 'var(--sub)', margin: '0 0 2px' }}>근거</p>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {evidence.map((e, i) => <EvidenceRow key={`${e.source}-${e.refId ?? i}-${i}`} e={e} />)}
      </ul>
    </div>
  );
}
