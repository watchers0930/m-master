// app/(dashboard)/consulting/board/components/SettingDiff.tsx
// 현재 설정 → 제안(또는 정확한 변경) 표. 서버가 준 문자열을 텍스트로만 보인다.
// unknown=true 는 '미확인'으로 표시하고, 값 없음(null)은 '—'(0·빈 값으로 추정하지 않음).
'use client';

import type { SettingRow } from '@/types/board';

const th = { padding: '6px 8px', textAlign: 'left', fontSize: 12, color: 'var(--sub)', fontWeight: 600 } as const;
const td = { padding: '6px 8px', borderTop: '1px solid var(--border2)', fontSize: 12, color: 'var(--text)', verticalAlign: 'top', wordBreak: 'break-all' } as const;

export function SettingDiff({ rows, title = '현재 → 제안', proposedLabel = '제안' }: { rows: SettingRow[]; title?: string; proposedLabel?: string }) {
  if (rows.length === 0) return null;
  return (
    <div>
      <p style={{ fontSize: 12, color: 'var(--sub)', margin: '0 0 4px' }}>{title}</p>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr><th style={th}>항목</th><th style={th}>현재</th><th style={th}>{proposedLabel}</th></tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={`${r.label}-${i}`}>
                <td style={{ ...td, fontWeight: 600 }}>{r.label}</td>
                <td style={{ ...td, color: r.unknown ? 'var(--sub)' : 'var(--text)' }}>{r.unknown ? '미확인' : r.current ?? '—'}</td>
                <td style={td}>{r.proposed ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
