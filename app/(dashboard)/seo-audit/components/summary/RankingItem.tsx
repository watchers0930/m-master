// app/(dashboard)/seo-audit/components/summary/RankingItem.tsx
// 현재 주제 키워드의 1페이지 안·밖. 첫 페이지 확인이 입증된 직접 검색만 세고 나머지는 이름을 나눠 보인다.
import type { RankSummary } from '@/types/seo';
import { TOPIC_UNKNOWN, checkedRangeText, observedText, rankExtras, rankHeadline } from '../../seo-text';
import { SummaryItem, SummaryNote, SummaryValue, type ItemState } from './SummaryItem';

interface Props { data: RankSummary | null; state: ItemState; onRetry: () => void; retrying: boolean }

export function RankingItem({ data, state, onRetry, retrying }: Props) {
  const range = data && checkedRangeText(data.checkedRange);
  return (
    <SummaryItem
      title="순위 현황" source="실제 검색 결과 · 키워드·엔진·기기별 마지막 유효 관측(판정 못 한 시도 제외)" state={state} noneText={TOPIC_UNKNOWN}
      onRetry={onRetry} retrying={retrying} basis={data && observedText(data)}
    >
      {data && (
        <>
          <SummaryValue>{rankHeadline(data)}</SummaryValue>
          {range && <SummaryNote>{range}</SummaryNote>}
          {rankExtras(data).map((line) => <SummaryNote key={line}>{line}</SummaryNote>)}
        </>
      )}
    </SummaryItem>
  );
}
