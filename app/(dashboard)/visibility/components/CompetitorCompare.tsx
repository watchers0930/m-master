// app/(dashboard)/visibility/components/CompetitorCompare.tsx
// 경쟁사 언급 비교. 경쟁사마다 등록된 질문이 달라 분모도 다르므로 표본과 질문 수를 함께 적는다.
'use client';

import type { CompetitorRow } from '@/types/visibility-overview';
import { formatRate } from '../constants';
import { NOT_MEASURED, count } from '../visibility-text';

function Row({ c }: { c: CompetitorRow }) {
  const measured = c.mentionRate !== null && c.validSamples > 0;
  return (
    <tr>
      <th scope="row" style={{ fontWeight: 600 }}>{c.label} {c.cited && <span className="vis-tag vis-tag-own">인용됨</span>}</th>
      <td className="vis-num">{measured ? `${count(c.mentionedCount)}/${count(c.validSamples)}` : NOT_MEASURED}</td>
      <td className="vis-num">{measured ? formatRate(c.mentionRate) : '—'}</td>
      <td className="vis-num">{count(c.questionCount)}개</td>
      <td style={{ width: '25%' }}>
        <div aria-hidden="true" style={{ height: 7, marginTop: 5, background: 'var(--n100)', borderRadius: 4, overflow: 'hidden' }}>
          <div style={{ width: `${Math.min((c.mentionRate ?? 0) * 100, 100)}%`, height: '100%', background: 'var(--amber-500)' }} />
        </div>
      </td>
    </tr>
  );
}

export function CompetitorCompare({ competitors }: { competitors: CompetitorRow[] }) {
  return (
    <section className="card" aria-labelledby="vis-competitors">
      <div className="card-head" style={{ flexWrap: 'wrap' }}>
        <h2 id="vis-competitors" className="card-title">경쟁사 언급 비교</h2>
        <span style={{ fontSize: 12, color: 'var(--sub)' }}>경쟁사마다 대상 질문과 유효 표본이 다름</span>
      </div>
      {competitors.length === 0 ? (
        <p style={{ textAlign: 'center', fontSize: 12, color: 'var(--sub)', padding: '32px 16px' }}>경쟁사 언급 데이터가 없습니다</p>
      ) : (
        <div className="vis-scroll" tabIndex={0} role="region" aria-label="경쟁사 비교 표(가로 스크롤)">
          <table className="vis-table" style={{ minWidth: 480 }}>
            <caption className="sr-only">경쟁사별 언급 건수, 유효 표본, 질문 수</caption>
            <thead>
              <tr>
                <th scope="col">경쟁사</th><th scope="col" className="vis-num">언급/유효 표본</th><th scope="col" className="vis-num">언급률</th>
                <th scope="col" className="vis-num">질문</th><th scope="col"><span className="sr-only">언급률 막대</span></th>
              </tr>
            </thead>
            <tbody>{competitors.map((c) => <Row key={c.label} c={c} />)}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}
