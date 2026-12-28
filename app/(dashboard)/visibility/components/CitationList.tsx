// app/(dashboard)/visibility/components/CitationList.tsx
// 최신순 인용 상세(접힘). 처음 열 때 조회한다. 번호는 불러온 순서, 답변 안 순서는 따로 적는다.
'use client';

import type { CitationRow } from '@/types/visibility-overview';
import { formatKst } from '@/lib/utils/kst';
import { CollapsibleSection } from '../../components/CollapsibleSection';
import type { CitationFilters } from '../api';
import { ENGINE_LABELS } from '../constants';
import { useCitations } from '../hooks/use-citations';
import { count } from '../visibility-text';

const ellipsis = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'block' } as const;

function Row({ c, no }: { c: CitationRow; no: number }) {
  return (
    <li style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 10, padding: '10px 16px', borderBottom: '1px solid var(--border2)', fontSize: 12 }}>
      <span style={{ minWidth: 34, fontWeight: 700, color: 'var(--sub)' }}>{count(no)}</span>
      <div style={{ flex: '1 1 220px', minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ ...ellipsis, fontWeight: 600, color: 'var(--text)' }}>{c.title || c.host || '제목 없음'}</span>
          {c.isOwnDomain && <span className="vis-tag vis-tag-own">자사</span>}
        </div>
        {c.host
          ? <a href={c.url} target="_blank" rel="noopener noreferrer nofollow" style={{ ...ellipsis, color: 'var(--blue-500)' }}>{c.url}</a>
          : <span style={{ ...ellipsis, color: 'var(--sub)' }}>{c.url} (잘못된 주소)</span>}
      </div>
      <div style={{ color: 'var(--sub)', textAlign: 'right' }}>
        <div>{ENGINE_LABELS[c.engine]} · 답변 내 {c.position}번째</div>
        <div>{formatKst(c.capturedAt)}</div>
      </div>
    </li>
  );
}

function Notice({ message, onRetry, busy }: { message: string; onRetry: () => void; busy: boolean }) {
  return (
    <div role="alert" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '12px 16px', fontSize: 12, color: '#dc2626' }}>
      {message}
      <button type="button" className="btn btn-ghost" disabled={busy} onClick={onRetry}>{busy ? '불러오는 중…' : '다시 시도'}</button>
    </div>
  );
}

function ListBody({ query }: { query: ReturnType<typeof useCitations> }) {
  const { data, error, isFetching, hasNextPage, isFetchNextPageError } = query;
  const more = () => { void query.fetchNextPage(); };
  const retry = isFetchNextPageError ? more : () => { void query.refetch(); };
  const items = data?.pages.flatMap((p) => p.items) ?? [];
  if (!data && !error) return <p role="status" style={{ padding: 32, textAlign: 'center', fontSize: 12, color: 'var(--sub)' }}>불러오는 중…</p>;
  return (
    <>
      {data && items.length === 0 && <p style={{ padding: 32, textAlign: 'center', fontSize: 12, color: 'var(--sub)' }}>이 범위에 인용이 없습니다</p>}
      {items.length > 0 && <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>{items.map((c, i) => <Row key={c.id} c={c} no={i + 1} />)}</ol>}
      {error && <Notice message={error.message} onRetry={retry} busy={isFetching} />}
      {hasNextPage && !error && (
        <button type="button" className="btn btn-ghost" style={{ margin: '10px 16px', alignSelf: 'flex-start' }} disabled={isFetching} onClick={more}>
          {isFetching ? '불러오는 중…' : `인용 더 보기(현재 ${count(items.length)}건)`}
        </button>
      )}
    </>
  );
}

export function CitationList({ filters, open, onOpenChange }: { filters: CitationFilters; open: boolean; onOpenChange: (open: boolean) => void }) {
  const query = useCitations(filters, open);
  return (
    <CollapsibleSection id="vis-citations" title="인용 상세" summary="AI 답변이 인용한 주소, 최신순" open={open} onOpenChange={onOpenChange}>
      <div className="card"><ListBody query={query} /></div>
    </CollapsibleSection>
  );
}
