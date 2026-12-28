// app/(dashboard)/seo-audit/components/summary/TechnicalItem.tsx
// 마지막 완료 기술 진단. 점검 범위가 점수보다 먼저다(1페이지 결과를 사이트 전체로 읽지 않게).
import type { TechnicalOverview } from '@/types/seo';
import { COVERAGE_LABEL, coverageText, formatDate } from '../../constants';
import { crawlScopeText, problemCountsText } from '../../seo-text';
import { SummaryItem, SummaryNote, SummaryValue, type ItemState } from './SummaryItem';

interface Props { data: TechnicalOverview | null; state: ItemState; onRetry: () => void; retrying: boolean }

export function TechnicalItem({ data, state, onRetry, retrying }: Props) {
  return (
    <SummaryItem
      title="기술 상태" source="기술 진단" state={state} onRetry={onRetry} retrying={retrying}
      basis={data && `완료 ${formatDate(data.completedAt)}`}
    >
      {data && (
        <>
          <SummaryValue>{crawlScopeText(data.crawledPages)}</SummaryValue>
          <SummaryNote>{problemCountsText(data.counts)}</SummaryNote>
          <SummaryNote>
            {data.score.kind === 'score' ? `점수 ${data.score.score}점` : '판정 부족'} · {COVERAGE_LABEL} {coverageText(data.score.coverage)}
          </SummaryNote>
        </>
      )}
    </SummaryItem>
  );
}
