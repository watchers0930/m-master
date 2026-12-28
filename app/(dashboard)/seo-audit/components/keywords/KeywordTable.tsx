// app/(dashboard)/seo-audit/components/keywords/KeywordTable.tsx
// 키워드 표(현재 주제·이전 진단 공용). 광고 경쟁도는 SEO 난이도가 아니다.
// 갱신에 실패해 보존된 과거 순위와 오래된 순위는 최신처럼 보이지 않게 글자로 구분한다.
'use client';

import type { ReactNode } from 'react';
import type { SeoKeywordDTO } from '@/types/seo';
import { ENGINE_LABELS, RANK_STATUS_META, formatDate, formatPercent, formatVolume, isStale } from '../../constants';
import type { PagedList } from '../../hooks/use-paged-list';
import { PagedListBody } from '../PagedListBody';

interface Props {
  caption: string;
  list: Omit<PagedList<SeoKeywordDTO>, 'first'>;
  empty: ReactNode;
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
}

const cell = { padding: '8px 8px' } as const;
const right = { ...cell, textAlign: 'right' } as const;
const edge = { padding: '8px 16px' } as const;
const note = { fontSize: 12, color: 'var(--sub)', fontWeight: 400 } as const;

/** 보존된 과거 순위인지와 그 이유 */
function staleReason(k: SeoKeywordDTO): string | null {
  if (k.rank === null) return null;
  if (k.rankStatus === 'failed' || k.rankStatus === 'pending') return '갱신 실패 · 과거값';
  return isStale(k.rankObservedAt) ? '오래됨' : null;
}

function RankCell({ k, stale }: { k: SeoKeywordDTO; stale: string | null }) {
  if (k.rank === null) return <span style={{ color: 'var(--sub)' }}>{k.rankStatus ? RANK_STATUS_META[k.rankStatus].label : '—'}</span>;
  return (
    <>
      <span style={{ color: stale ? 'var(--sub)' : 'var(--text)', fontWeight: 700 }}>{k.rank}위</span>
      {stale && <div style={{ ...note, color: 'var(--amber-700)', fontWeight: 600 }}>{stale}</div>}
      {k.rankObservedAt && <div style={note}>관측 {formatDate(k.rankObservedAt)}</div>}
    </>
  );
}

function Row({ k, checked, onToggle }: { k: SeoKeywordDTO; checked: boolean; onToggle: (id: string) => void }) {
  const stale = staleReason(k);
  const volumeNote = [k.volumePeriod, k.metricsUpdatedAt && `갱신 ${formatDate(k.metricsUpdatedAt)}`].filter(Boolean).join(' · ');
  return (
    <tr style={{ borderTop: '1px solid var(--border2)' }}>
      <td style={edge}>
        <input type="checkbox" checked={checked} onChange={() => onToggle(k.id)} aria-label={`${k.keyword}(${ENGINE_LABELS[k.engine]}) 선택`} />
      </td>
      <th scope="row" style={{ ...cell, textAlign: 'left', color: 'var(--text)', fontWeight: 600, maxWidth: 220, wordBreak: 'break-word' }}>{k.keyword}</th>
      <td style={{ ...cell, color: 'var(--sub)' }}>{ENGINE_LABELS[k.engine]}</td>
      <td style={{ ...right, color: 'var(--text)' }}>
        {formatVolume(k.searchVolume, k.volumeScale)}
        {volumeNote && <div style={note}>{volumeNote}</div>}
      </td>
      <td style={{ ...right, color: 'var(--sub)' }}>{formatPercent(k.competition)}</td>
      <td style={right}><RankCell k={k} stale={stale} /></td>
      <td style={edge}>
        {k.isOpportunity ? (
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--green-700)', background: 'var(--green-100)', borderRadius: 4, padding: '2px 7px', whiteSpace: 'nowrap' }}>
            기회{stale && '(과거 관측)'}
          </span>
        ) : <span style={note}>—</span>}
      </td>
    </tr>
  );
}

export function KeywordTable({ caption, list, empty, selected, onToggle }: Props) {
  return (
    <PagedListBody list={list} empty={empty}>
      <div className="table-scroll" tabIndex={0} role="region" aria-label={caption}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr style={{ textAlign: 'left', color: 'var(--sub)' }}>
              <th scope="col" style={{ ...edge, width: 28 }}><span className="sr-only">선택</span></th>
              <th scope="col" style={cell}>키워드</th>
              <th scope="col" style={cell}>엔진</th>
              <th scope="col" style={right}>검색량</th>
              <th scope="col" style={right}>광고 경쟁도</th>
              <th scope="col" style={right}>최근 순위</th>
              <th scope="col" style={edge}>기회</th>
            </tr>
          </thead>
          <tbody>
            {list.items.map((k) => <Row key={k.id} k={k} checked={selected.has(k.id)} onToggle={onToggle} />)}
          </tbody>
        </table>
      </div>
    </PagedListBody>
  );
}
