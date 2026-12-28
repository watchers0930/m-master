// app/(dashboard)/seo-audit/components/KeywordRankingTable.tsx
// 순위 표(최신 관측·지난 기록 공용, 읽기 전용). 1페이지 판정은 서버의 verdict 를 그대로 쓴다.
// 확인 범위는 실제로 돌려받은 순위 수(returnedRange)다. 요청 깊이(100)는 표시하지 않는다.
'use client';

import type { ReactNode } from 'react';
import type { SeoRankingDTO } from '@/types/seo';
import { ENGINE_LABELS, SOURCE_LABELS, formatDateTime } from '../constants';
import type { PagedList } from '../hooks/use-paged-list';
import { observedCellText, rankCellText } from '../seo-text';
import { PagedListBody } from './PagedListBody';

interface Props {
  caption: string;
  list: Omit<PagedList<SeoRankingDTO>, 'first'>;
  empty: ReactNode;
}

const DEVICE_LABELS: Record<string, string> = { desktop: 'PC', mobile: '모바일' };
const cell = { padding: '8px 8px', color: 'var(--sub)' } as const;
const edge = { padding: '8px 16px' } as const;

function Row({ r }: { r: SeoRankingDTO }) {
  return (
    <tr style={{ borderTop: '1px solid var(--border2)' }}>
      <th scope="row" style={{ ...edge, textAlign: 'left', color: 'var(--text)', fontWeight: 600, maxWidth: 200, wordBreak: 'break-word' }}>{r.keyword}</th>
      <td style={cell}>{ENGINE_LABELS[r.engine]}</td>
      <td style={cell}>{DEVICE_LABELS[r.device] ?? r.device}</td>
      <td style={{ ...cell, color: 'var(--text)', fontWeight: r.rank === null ? 400 : 700 }}>{rankCellText(r)}</td>
      <td style={cell}>{SOURCE_LABELS[r.source]}</td>
      <td style={{ ...edge, color: 'var(--sub)' }} title={`수집 ${formatDateTime(r.capturedAt)}`}>{observedCellText(r)}</td>
    </tr>
  );
}

export function KeywordRankingTable({ caption, list, empty }: Props) {
  return (
    <PagedListBody list={list} empty={empty}>
      <div className="table-scroll" tabIndex={0} role="region" aria-label={caption}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr style={{ textAlign: 'left', color: 'var(--sub)' }}>
              <th scope="col" style={edge}>키워드</th>
              <th scope="col" style={cell}>엔진</th>
              <th scope="col" style={cell}>기기</th>
              <th scope="col" style={cell}>순위</th>
              <th scope="col" style={cell}>출처</th>
              <th scope="col" style={edge}>관측일</th>
            </tr>
          </thead>
          <tbody>{list.items.map((r) => <Row key={r.id} r={r} />)}</tbody>
        </table>
      </div>
    </PagedListBody>
  );
}
