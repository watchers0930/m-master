// app/(dashboard)/visibility/components/CaptureCostNote.tsx
// 즉시 수집 비용 안내. 예약액(예산 확보용)과 공급사 비용 기록은 뜻이 달라 나눠 적는다.
import type { VisibilityQueryDTO } from '@/types/visibility';
import type { EngineCost } from '@/types/visibility-overview';
import { captureCostText } from '../visibility-text';

export function CaptureCostNote({ query, engineCosts }: { query: VisibilityQueryDTO; engineCosts: EngineCost[] | null }) {
  const { reserve, actual } = captureCostText(query, engineCosts);
  return (
    <p style={{ fontSize: 11, color: 'var(--sub)', lineHeight: 1.5 }}>
      즉시 수집: {reserve}
      <br />
      {actual}
    </p>
  );
}
