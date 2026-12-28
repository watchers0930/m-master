// app/(dashboard)/seo-audit/components/PagedListBody.tsx
// 커서 목록의 공용 상태 표시 — 첫 조회(로딩·실패·빈 목록)와 표 아래(더 보기·재조회 실패).
'use client';

import type { ReactNode } from 'react';
import type { PagedList } from '../hooks/use-paged-list';
import { RetryLine } from './summary/SummaryItem';

type ListState = Omit<PagedList<unknown>, 'first'>;

const box = { padding: '28px 16px', fontSize: 12, color: 'var(--sub)', textAlign: 'center' } as const;

export function PagedListBody({ list, empty, children }: { list: ListState; empty: ReactNode; children: ReactNode }) {
  if (list.error) return <div style={box}><RetryLine message={list.error} onRetry={list.retry} retrying={list.busy} /></div>;
  if (list.loading) return <p role="status" style={box}>불러오는 중…</p>;
  return (
    <>
      {list.items.length === 0 ? <p style={box}>{empty}</p> : children}
      {list.failure && <div style={{ padding: '10px 16px' }}><RetryLine message={`새로 불러오지 못해 이전 목록을 보여줍니다 — ${list.failure}`} onRetry={list.retry} retrying={list.busy} /></div>}
      {list.hasMore && !list.failure && (
        <div style={{ padding: '10px 16px', textAlign: 'center', borderTop: '1px solid var(--border2)' }}>
          <button type="button" className="btn btn-ghost" disabled={list.busy} onClick={list.loadMore}>
            {list.fetchingMore ? '불러오는 중…' : '더 보기'}
          </button>
        </div>
      )}
    </>
  );
}
