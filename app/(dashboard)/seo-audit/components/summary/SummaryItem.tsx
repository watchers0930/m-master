// app/(dashboard)/seo-audit/components/summary/SummaryItem.tsx
// 요약 항목의 공용 틀 — 제목·값·기준·출처. 값이 없는 상태(로딩·실패·기록 없음)에서는 값을 그리지 않는다(0 금지).
import type { ReactNode } from 'react';
import { LOAD_FAILED, NO_RECORD } from '../../seo-text';

export type ItemState = 'ok' | 'loading' | 'error' | 'none';

interface Props {
  title: string;
  state: ItemState;
  /** 기준 날짜·범위 */
  basis?: string | null;
  source: string;
  onRetry: () => void;
  retrying: boolean;
  noneText?: string;
  /** 값의 상태와 무관하게 항상 보일 내용(설정 이동 등) */
  footer?: ReactNode;
  children?: ReactNode;
}

export function SummaryValue({ children, color = 'var(--text)' }: { children: ReactNode; color?: string }) {
  return <p style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.4, color }}>{children}</p>;
}

export function SummaryNote({ children, warn = false }: { children: ReactNode; warn?: boolean }) {
  return <p style={{ fontSize: 12, lineHeight: 1.6, color: warn ? 'var(--amber-700)' : 'var(--sub)' }}>{children}</p>;
}

export function RetryLine({ message = LOAD_FAILED, onRetry, retrying }: { message?: string; onRetry: () => void; retrying: boolean }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12, color: '#b91c1c' }}>
      <span role="alert">{message}</span>
      <button type="button" className="btn btn-ghost" style={{ padding: '3px 10px' }} disabled={retrying} onClick={onRetry}>
        {retrying ? '불러오는 중…' : '다시 시도'}
      </button>
    </div>
  );
}

export function SummaryItem({ title, state, basis, source, onRetry, retrying, noneText = NO_RECORD, footer, children }: Props) {
  return (
    <section className="card" aria-label={title} style={{ padding: '14px 16px', gap: 6 }}>
      <h3 style={{ fontSize: 12, fontWeight: 600, color: 'var(--sub)' }}>{title}</h3>
      {state === 'loading' && <p role="status" style={{ fontSize: 12, color: 'var(--sub)', minHeight: 44 }}>불러오는 중…</p>}
      {state === 'error' && <RetryLine onRetry={onRetry} retrying={retrying} />}
      {state === 'none' && <SummaryValue color="var(--sub)">{noneText}</SummaryValue>}
      {state === 'ok' && children}
      {footer}
      <p style={{ fontSize: 11, color: 'var(--sub)', marginTop: 'auto', paddingTop: 4 }}>
        {[state === 'ok' ? basis : null, source].filter(Boolean).join(' · ')}
      </p>
    </section>
  );
}
