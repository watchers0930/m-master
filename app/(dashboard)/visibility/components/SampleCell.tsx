// app/(dashboard)/visibility/components/SampleCell.tsx
// 질문 표의 칸 하나. 언급과 인용은 각자의 유효 표본을 분모로 적고, 측정하지 못한 이유는 0과 구분한다.
import type { QuestionCell } from '@/types/visibility-overview';
import { NOT_TARGET, sampleText } from '../visibility-text';

export function SampleCell({ cell }: { cell: QuestionCell | undefined }) {
  if (!cell) return <span style={{ color: 'var(--sub)' }}>{NOT_TARGET}</span>;
  const { mention, citation, rest } = sampleText(cell);
  return (
    <>
      <span style={{ display: 'block', color: cell.mentionValid > 0 ? 'var(--text)' : 'var(--sub)' }}>언급 {mention}</span>
      <span style={{ display: 'block', color: cell.citationValid > 0 ? 'var(--text)' : 'var(--sub)' }}>인용 {citation}</span>
      {rest.length > 0 && <span style={{ display: 'block', fontSize: 11, fontWeight: 400, color: 'var(--sub)' }}>{rest.join(' · ')}</span>}
      {!cell.configured && <span className="vis-tag">과거 수집</span>}
    </>
  );
}
