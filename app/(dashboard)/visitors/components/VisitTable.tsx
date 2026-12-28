// 방문자 분석 표 공용 틀 — caption·scope, 카드 안 가로 스크롤(키보드로도 스크롤 가능). 표시 전용.
import type { ReactNode } from 'react';

export interface VisitTableRow { key: string; head: ReactNode; cells: ReactNode[] }

interface Props {
  caption: string;
  /** 첫 열은 행 이름(왼쪽), 나머지는 숫자(오른쪽) */
  columns: string[];
  rows: VisitTableRow[];
  minWidth?: number;
  maxHeight?: number;
}

export function VisitTable({ caption, columns, rows, minWidth = 0, maxHeight }: Props) {
  return (
    <div role="region" aria-label={caption} tabIndex={0} className="table-scroll" style={{ maxHeight: maxHeight ?? 'none' }}>
      <table style={{ width: '100%', minWidth, borderCollapse: 'collapse', fontSize: 12 }}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr style={{ color: 'var(--sub)' }}>
            {columns.map((column, i) => (
              <th key={column} scope="col" style={{ padding: '8px 6px', textAlign: i === 0 ? 'left' : 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>{column}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} style={{ borderTop: '1px solid var(--n100)', verticalAlign: 'top' }}>
              <th scope="row" style={{ padding: '8px 6px', textAlign: 'left', fontWeight: 600, overflowWrap: 'anywhere' }}>{row.head}</th>
              {row.cells.map((cell, i) => <td key={columns[i + 1]} style={{ padding: '8px 6px', textAlign: 'right', whiteSpace: 'nowrap' }}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 카드 안의 작은 설명 글 */
export function Note({ children }: { children: ReactNode }) {
  return <p style={{ fontSize: 12, color: 'var(--sub)', lineHeight: 1.6 }}>{children}</p>;
}
