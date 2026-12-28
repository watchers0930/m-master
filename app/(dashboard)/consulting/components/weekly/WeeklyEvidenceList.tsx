// app/(dashboard)/consulting/components/weekly/WeeklyEvidenceList.tsx
// 판단에 쓴 수치 표: 값·기간·출처. 값이 없으면 0 이 아니라 '—'와 사유를 보여준다. 합계·비율을 다시 계산하지 않는다.
import type { CSSProperties } from 'react';
import type { WeeklyEvidence } from '../../types';
import { EVIDENCE_SOURCE_LABELS, evidenceValueText } from '../../weekly-text';

const TH: CSSProperties = { padding: '6px 8px', fontWeight: 600, textAlign: 'left', whiteSpace: 'nowrap' };
const TD: CSSProperties = { padding: '6px 8px', textAlign: 'left', verticalAlign: 'top' };

export function WeeklyEvidenceList({ evidence }: { evidence: WeeklyEvidence[] }) {
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', minWidth: 460, borderCollapse: 'collapse', fontSize: 12 }}>
        <caption className="sr-only">이번 주 판단의 근거 수치</caption>
        <thead>
          <tr style={{ color: 'var(--sub)', background: 'var(--n50)' }}>
            <th scope="col" style={TH}>근거</th>
            <th scope="col" style={{ ...TH, textAlign: 'right' }}>값</th>
            <th scope="col" style={TH}>기간</th>
            <th scope="col" style={TH}>출처</th>
          </tr>
        </thead>
        <tbody>
          {evidence.map((e) => (
            <tr key={e.id} className="print-keep" style={{ borderBottom: '1px solid var(--n100)' }}>
              <th scope="row" style={{ ...TD, fontWeight: 500, color: 'var(--text)' }}>
                {e.label}
                {e.note && <span style={{ display: 'block', fontWeight: 400, color: 'var(--sub)' }}>{e.note}</span>}
              </th>
              <td style={{ ...TD, textAlign: 'right', fontWeight: 700, color: 'var(--text)', whiteSpace: 'nowrap' }}>{evidenceValueText(e)}</td>
              <td style={{ ...TD, color: 'var(--sub)', whiteSpace: 'nowrap' }}>{e.period.from} ~ {e.period.to}</td>
              <td style={{ ...TD, color: 'var(--sub)', whiteSpace: 'nowrap' }}>{EVIDENCE_SOURCE_LABELS[e.source]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
