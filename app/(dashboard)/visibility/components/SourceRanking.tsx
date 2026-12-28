// app/(dashboard)/visibility/components/SourceRanking.tsx
// AI가 근거로 쓰는 출처 순위(호스트별 인용 항목 수). 순위·자사 판정은 서버 값이다.
'use client';

import { useState } from 'react';
import type { RankedHost, SourceRanking as Ranking } from '@/types/visibility-overview';
import { count } from '../visibility-text';

const COLLAPSED = 10;

function ownText(own: RankedHost[], hostCount: number): string {
  if (own.length === 0) return `자사 도메인은 전체 ${count(hostCount)}개 출처에 없습니다`;
  return `자사: ${own.map((h) => `${h.host} ${count(h.rank)}위(${count(h.ownCount)}건)`).join(', ')}`;
}

function HostRow({ h }: { h: RankedHost }) {
  return (
    <tr>
      <td className="vis-num">{h.rank}</td>
      <th scope="row" style={{ fontWeight: 600 }}>
        {h.host} {h.ownCount > 0 && <span className="vis-tag vis-tag-own">{h.ownCount === h.count ? '자사' : `자사 ${count(h.ownCount)}건`}</span>}
      </th>
      <td className="vis-num">{count(h.count)}건</td>
    </tr>
  );
}

export function SourceRanking({ sources }: { sources: Ranking }) {
  const [expanded, setExpanded] = useState(false);
  const { hosts, own, hostCount, itemCount, excludedItems } = sources;
  const shown = expanded ? hosts : hosts.slice(0, COLLAPSED);
  return (
    <section className="card" aria-labelledby="vis-sources">
      <div className="card-head" style={{ flexWrap: 'wrap' }}>
        <h2 id="vis-sources" className="card-title">AI가 근거로 쓰는 출처</h2>
        <span style={{ fontSize: 12, color: 'var(--sub)' }}>출처 {count(hostCount)}개 · 인용 {count(itemCount)}건</span>
      </div>
      {hosts.length === 0 ? (
        <p style={{ padding: '32px 16px', textAlign: 'center', fontSize: 12, color: 'var(--sub)' }}>이 범위에 인용이 없습니다</p>
      ) : (
        <>
          <p style={{ padding: '10px 16px 6px', fontSize: 12, fontWeight: 600, color: 'var(--text)' }}>{ownText(own, hostCount)}</p>
          <table id="vis-source-table" className="vis-table">
            <caption className="sr-only">출처별 인용 건수 순위</caption>
            <thead>
              <tr><th scope="col" className="vis-num" style={{ width: 52 }}>순위</th><th scope="col">출처</th><th scope="col" className="vis-num">인용</th></tr>
            </thead>
            <tbody>{shown.map((h) => <HostRow key={h.host} h={h} />)}</tbody>
          </table>
        </>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '10px 16px' }}>
        {hosts.length > COLLAPSED && (
          <button type="button" className="btn btn-ghost" aria-expanded={expanded} aria-controls="vis-source-table" onClick={() => setExpanded(!expanded)}>
            {expanded ? `상위 ${COLLAPSED}개만 보기` : `상위 ${hosts.length}개 보기`}
          </button>
        )}
        <p style={{ fontSize: 12, color: 'var(--sub)', flex: 1, minWidth: 200 }}>
          수집에 성공한 답변의 인용을 항목마다 셉니다. 같은 주소가 반복돼도 각각 셉니다.
          {excludedItems > 0 && ` 주소가 잘못된 ${count(excludedItems)}건은 뺐습니다.`}
        </p>
      </div>
    </section>
  );
}
