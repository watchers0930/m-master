// app/(dashboard)/seo-audit/components/Fold.tsx
// 카드 안의 작은 접기(원본값·영향 URL·통과 항목). 처음에는 닫혀 있고 내용은 열 때만 그린다.
'use client';

import { useId, useState, type ReactNode } from 'react';

export function Fold({ label, children, padded = false }: { label: string; children: ReactNode; padded?: boolean }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div style={padded ? { borderTop: '1px solid var(--border2)' } : undefined}>
      <button
        type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}
        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'none', border: 'none', padding: padded ? '11px 16px' : '2px 0', fontSize: 12, fontWeight: 600, color: 'var(--sub)' }}
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" style={{ transform: open ? 'rotate(180deg)' : 'none' }}>
          <path d="M6 9l6 6 6-6" />
        </svg>
        {label}
      </button>
      <div id={id} hidden={!open}>{open && children}</div>
    </div>
  );
}
