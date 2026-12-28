// app/(dashboard)/visibility/components/QuestionTable.tsx
// 질문 × 엔진 표. 정렬·분류·합계는 서버 값을 그대로 쓰고, 여기서는 50행씩 끊어 보여주기만 한다.
'use client';

import { useState } from 'react';
import type { EngineTotals, QuestionRow, VisibilityOverview } from '@/types/visibility-overview';
import { ENGINE_LABELS } from '../constants';
import { GROUP_LABELS, count, sampleText } from '../visibility-text';
import { SampleCell } from './SampleCell';

const PAGE = 50;

function Row({ row, engines }: { row: QuestionRow; engines: EngineTotals[] }) {
  const zero = row.mentionState === 'zero';
  const total = sampleText(row.totals);
  return (
    <tr className={zero ? 'vis-zero' : undefined}>
      <th scope="row" className="vis-first">
        <span style={{ display: 'block' }}>{row.query}</span>
        <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4, marginTop: 3, fontSize: 11, fontWeight: 400, color: 'var(--sub)' }}>
          {zero && <span className="vis-tag vis-tag-zero">언급 0</span>}
          {!row.current && <span className="vis-tag">과거 질문</span>}
          전체 언급 {total.mention} · 인용 {total.citation}
        </span>
      </th>
      {engines.map((e) => <td key={e.engine}><SampleCell cell={row.cells.find((c) => c.engine === e.engine)} /></td>)}
    </tr>
  );
}

export function QuestionTable({ groups, engines, questions, questionsTruncated }: Pick<VisibilityOverview, 'groups' | 'engines' | 'questions' | 'questionsTruncated'>) {
  const [limit, setLimit] = useState(PAGE);
  const shown = questions.slice(0, limit);
  const total = groups.reduce((sum, g) => sum + g.questionCount, 0);

  return (
    <section className="card vis-host" aria-labelledby="vis-questions">
      <div className="card-head" style={{ flexWrap: 'wrap' }}>
        <h2 id="vis-questions" className="card-title">어떤 질문에서 빠지는지</h2>
        <span style={{ fontSize: 12, color: 'var(--sub)' }}>질문 {count(total)}개 · 건수/유효 표본</span>
      </div>
      {questions.length === 0 ? (
        <p style={{ padding: '32px 16px', textAlign: 'center', fontSize: 12, color: 'var(--sub)' }}>이 범위에 해당하는 질문이 없습니다</p>
      ) : (
        <div className="vis-scroll" tabIndex={0} role="region" aria-label="질문별 표(가로 스크롤)">
          <table className="vis-table vis-matrix">
            <caption className="sr-only">질문과 엔진별 언급·자사 인용 건수와 유효 표본</caption>
            <thead>
              <tr>
                <th scope="col" className="vis-first">질문</th>
                {engines.map((e) => <th key={e.engine} scope="col">{ENGINE_LABELS[e.engine]}</th>)}
              </tr>
            </thead>
            {groups.map(({ group, questionCount }) => {
              const rows = shown.filter((q) => q.group === group);
              if (rows.length === 0) return null;
              return (
                <tbody key={group}>
                  <tr className="vis-group-row">
                    <th scope="rowgroup" colSpan={engines.length + 1}><span>{GROUP_LABELS[group]} 질문 {count(questionCount)}개</span></th>
                  </tr>
                  {rows.map((row) => <Row key={row.id} row={row} engines={engines} />)}
                </tbody>
              );
            })}
            <tfoot>
              <tr>
                <th scope="row" className="vis-first">엔진 합계(전체 질문)</th>
                {engines.map((e) => <td key={e.engine}><SampleCell cell={e} /></td>)}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {(limit < questions.length || questionsTruncated) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '10px 16px' }}>
          {limit < questions.length && (
            <button type="button" className="btn btn-ghost" onClick={() => setLimit(limit + PAGE)}>
              질문 더 보기({count(shown.length)}/{count(questions.length)})
            </button>
          )}
          {questionsTruncated && <span style={{ fontSize: 12, color: 'var(--sub)' }}>표에는 앞의 {count(questions.length)}개만 나옵니다. 합계는 전체 질문 기준입니다</span>}
        </div>
      )}
    </section>
  );
}
