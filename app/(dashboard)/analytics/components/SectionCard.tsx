// 마케팅 성과 화면의 카드 틀(제목 + 설명 + 내용). 표시 전용.
import type { ReactNode } from 'react';

export function SectionCard({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) {
  return (
    <section className="card" style={{ padding: 16, gap: 12, minWidth: 0 }}>
      <div>
        <h2 style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>{title}</h2>
        {desc && <p style={{ fontSize: 12, color: 'var(--sub)', marginTop: 2 }}>{desc}</p>}
      </div>
      {children}
    </section>
  );
}

/** 이름 + 큰 숫자 + 보조 설명 */
export function Metric({ label, value, sub }: { label: string; value: string; sub?: ReactNode }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 12, color: 'var(--sub)' }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--text)', lineHeight: 1.3 }}>{value}</div>
      {sub && <div style={{ fontSize: 12, color: 'var(--sub)' }}>{sub}</div>}
    </div>
  );
}
