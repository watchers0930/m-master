'use client';

// 활동 목록 — 최근 날짜부터 묶어 보여주고, 직접 등록한 활동만 삭제할 수 있다.
// 링크는 서버가 안전하다고 준 url이 있을 때만 만든다. 제목·url_text는 글자로만 렌더링한다.
import { useDeleteActivity } from '@/hooks/useMarketingActivities';
import type { ActivitiesData, ActivityItem } from '@/types/marketing-performance';
import { activityCountText, KIND_TEXT } from './performance-text';

type Undated = ActivitiesData['undated'][number];

function groupByDate(items: ActivityItem[]): [string, ActivityItem[]][] {
  const groups = new Map<string, ActivityItem[]>();
  for (const item of items) {
    const group = groups.get(item.date);
    if (group) group.push(item);
    else groups.set(item.date, [item]);
  }
  return [...groups].sort(([a], [b]) => (a < b ? 1 : -1));
}

const tag = { fontSize: 11, fontWeight: 600, padding: '1px 6px', borderRadius: 4, whiteSpace: 'nowrap' } as const;

function Row({ item, onDelete, disabled, deleting }: { item: Undated; onDelete: () => void; disabled: boolean; deleting: boolean }) {
  const place = [item.target_name, item.url_text].filter((v, i, all) => v && all.indexOf(v) === i).join(' · ');
  return (
    <li style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderBottom: '1px solid var(--n100)' }}>
      <span style={{ ...tag, background: 'var(--blue-50)', color: 'var(--blue-500)' }}>{KIND_TEXT[item.kind] ?? item.kind}</span>
      <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
        {item.url
          ? <a href={item.url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--blue-600)', textDecoration: 'underline' }}>{item.title}</a>
          : item.title}
        {place && <span style={{ color: 'var(--sub)' }}> · {place}</span>}
        <span style={{ color: 'var(--sub)' }}> · {item.origin === 'manual' ? '직접 등록' : '발행 기록'}</span>
        {item.possible_duplicate && <span style={{ ...tag, marginLeft: 6, background: 'var(--amber-100)', color: 'var(--amber-700)' }}>중복일 수 있음</span>}
      </span>
      {item.deletable && (
        <button type="button" className="btn btn-ghost" disabled={disabled} onClick={onDelete} aria-label={`${item.title} 삭제`}>
          {deleting ? '삭제 중…' : '삭제'}
        </button>
      )}
    </li>
  );
}

interface Props { data: ActivitiesData; selectedDate: string | null; onClearDate: () => void }

export function ActivityList({ data, selectedDate, onClearDate }: Props) {
  const remove = useDeleteActivity();
  const items = selectedDate ? data.items.filter((i) => i.date === selectedDate) : data.items;

  const renderRow = (item: Undated) => (
    <Row
      key={`${item.origin}:${item.id}`} item={item} disabled={remove.isPending} deleting={remove.isPending && remove.variables === item.id}
      onDelete={() => { if (confirm(`'${item.title}' 활동을 삭제합니다. 되돌릴 수 없습니다. 계속할까요?`)) remove.mutate(item.id); }}
    />
  );
  const list = { listStyle: 'none', fontSize: 12 } as const;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {selectedDate && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
          <strong>{selectedDate} 활동 {activityCountText(items.length, data.truncated ? 'truncated' : 'complete')}</strong>
          <button type="button" className="btn btn-ghost" onClick={onClearDate}>전체 보기</button>
        </div>
      )}
      {remove.error && <p role="alert" style={{ fontSize: 12, color: '#b91c1c' }}>삭제하지 못했습니다 — {remove.error.message}</p>}
      {data.truncated && <p style={{ fontSize: 12, color: 'var(--sub)' }}>활동이 많아 최근 기록만 표시합니다.</p>}
      {items.length === 0 ? (
        <p style={{ fontSize: 12, color: 'var(--sub)' }}>이 기간에 기록된 활동이 없습니다. 빠진 활동은 아래에서 직접 등록할 수 있습니다.</p>
      ) : (
        <div style={{ maxHeight: 360, overflowY: 'auto' }}>
          {groupByDate(items).map(([date, group]) => (
            <div key={date} style={{ marginBottom: 10 }}>
              <h3 style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)' }}>{date}</h3>
              <ul style={list}>{group.map(renderRow)}</ul>
            </div>
          ))}
        </div>
      )}
      {!selectedDate && data.undated.length > 0 && (
        <details style={{ fontSize: 12 }}>
          <summary style={{ cursor: 'pointer', color: 'var(--sub)' }}>날짜 미확인 {data.undated.length}건</summary>
          <ul style={list}>{data.undated.map(renderRow)}</ul>
        </details>
      )}
    </div>
  );
}
