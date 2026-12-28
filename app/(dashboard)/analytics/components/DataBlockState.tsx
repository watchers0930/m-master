'use client';

// 조회 상태 표시 공용 부품 — 로딩·요청 실패(QueryArea)와 GA4가 아닌 블록의 데이터 없음·오류(DataBlockView).
// 규칙: 값이 없거나 실패하면 0을 그리지 않는다. 성공일 때만 children/render가 호출된다.
import type { ReactNode } from 'react';
import type { DataBlock } from '@/types/marketing-performance';
import { NOT_AVAILABLE } from './performance-text';

/** react-query 결과 중 화면에 필요한 부분만 */
export interface QueryLike<T> { data: T | undefined; error: Error | null; isFetching: boolean; refetch: () => unknown }

function RetryButton({ onRetry, busy }: { onRetry: () => void; busy: boolean }) {
  return (
    <button type="button" className="btn btn-ghost" disabled={busy} onClick={onRetry}>
      {busy ? '불러오는 중…' : '다시 시도'}
    </button>
  );
}

function ErrorNotice({ message, onRetry, busy }: { message: string; onRetry: () => void; busy: boolean }) {
  return (
    <div role="alert" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '20px 12px', fontSize: 12, color: '#b91c1c', textAlign: 'center' }}>
      <span style={{ fontWeight: 600 }}>{message}</span>
      <RetryButton onRetry={onRetry} busy={busy} />
    </div>
  );
}

export function QueryArea<T>({ query, children }: { query: QueryLike<T>; children: (data: T) => ReactNode }) {
  const retry = () => { void query.refetch(); };
  if (query.data !== undefined) {
    return (
      <>
        {query.error && (
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, fontSize: 12, color: '#b91c1c' }}>
            <span role="alert">새로 고치지 못해 이전에 불러온 값을 보여줍니다 — {query.error.message}</span>
            <RetryButton onRetry={retry} busy={query.isFetching} />
          </div>
        )}
        {children(query.data)}
      </>
    );
  }
  if (query.error) return <ErrorNotice message={query.error.message} onRetry={retry} busy={query.isFetching} />;
  return <div role="status" style={{ padding: 32, textAlign: 'center', fontSize: 12, color: 'var(--sub)' }}>불러오는 중…</div>;
}

export function DataBlockView<T, R extends string>({
  block, reasons, errorText, onRetry, busy, render,
}: {
  block: DataBlock<T, R>; reasons: Record<R, string>; errorText: string;
  onRetry: () => void; busy: boolean; render: (data: T) => ReactNode;
}) {
  if (block.state === 'ok') return <>{render(block.data)}</>;
  if (block.state === 'error') return <ErrorNotice message={errorText} onRetry={onRetry} busy={busy} />;
  return (
    <div style={{ fontSize: 12, color: 'var(--sub)' }}>
      <div style={{ fontSize: 22, fontWeight: 700, lineHeight: 1.3 }}>{NOT_AVAILABLE}</div>
      {reasons[block.reason]}
    </div>
  );
}
