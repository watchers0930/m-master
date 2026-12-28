// 화면 수치의 실제 범위 — 날짜·직전 기간·제외 조건과 그 한계. 표시 전용.
import type { VisitorsData } from '@/types/visitors';
import { exclusionText, scopeLine } from '../visitors-text';
import { Note } from './VisitTable';

/** 배치가 따로 실패할 수 있어 성공한 아무 블록에서 호스트를 가져온다 */
function hostOf({ summary, landings, daily, pages, devices, inflow }: VisitorsData): string | null {
  for (const block of [summary, landings, daily, pages, devices, inflow]) if (block.state === 'ok') return block.host;
  return null;
}

export function ScopeNotice({ data }: { data: VisitorsData }) {
  const { scope, summary } = data;
  return (
    <div>
      <p style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)', lineHeight: 1.6, overflowWrap: 'anywhere' }}>{scopeLine(scope, hostOf(data))}</p>
      <Note>{exclusionText(scope, summary.state === 'ok' ? summary.data.internalTouched : null)}</Note>
      <Note>오늘은 아직 끝나지 않았고 최근 수치는 GA4 처리에 따라 바뀔 수 있습니다</Note>
    </div>
  );
}
