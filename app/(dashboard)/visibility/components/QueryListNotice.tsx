// app/(dashboard)/visibility/components/QueryListNotice.tsx
// 질문 목록을 새로 고치지 못했거나 더 불러오지 못했을 때의 안내와 각각의 재시도.
'use client';

import type { ListNotice } from '../hooks/use-question-list';

interface Props {
  notice: ListNotice | null;
  onRefresh: () => void;
  onLoadMore: () => void;
}

export function QueryListNotice({ notice, onRefresh, onLoadMore }: Props) {
  if (!notice) return null;
  if (notice.kind === 'refreshing') return <p role="status" style={{ fontSize: 12, color: 'var(--sub)' }}>질문 목록을 다시 불러오는 중…</p>;
  const more = notice.kind === 'more';
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 12, color: '#b91c1c' }}>
      <span role="alert">
        {more ? '질문을 더 불러오지 못했습니다' : '질문 목록을 새로 고치지 못해 이전에 불러온 설정과 비용을 보여줍니다'} — {notice.message}
      </span>
      <button type="button" className="btn btn-ghost" style={{ padding: '4px 10px' }} onClick={more ? onLoadMore : onRefresh}>
        {more ? '이어서 불러오기' : '목록 새로 고침'}
      </button>
    </div>
  );
}
