// app/(dashboard)/seo-audit/components/summary/KeywordItem.tsx
// 현재 주제 키워드 중 기회 개수. 서버가 전체를 센 값이며 불러온 페이지 수가 아니다.
import type { TopicOverview } from '@/types/seo';
import { TOPIC_UNKNOWN, countText, newerAttemptText, topicBasisText } from '../../seo-text';
import { SummaryItem, SummaryNote, SummaryValue, type ItemState } from './SummaryItem';

interface Props { topic: TopicOverview | null; state: ItemState; onRetry: () => void; retrying: boolean }

export function KeywordItem({ topic, state, onRetry, retrying }: Props) {
  const attempt = topic && newerAttemptText(topic.newerAttempt);
  return (
    <SummaryItem
      title="키워드 기회" source="저장된 키워드" state={state} onRetry={onRetry} retrying={retrying}
      basis={topic?.basis && topicBasisText(topic.basis)}
    >
      {topic && (topic.basis && topic.current ? (
        <SummaryValue>
          기회 {countText(topic.current.opportunities)}
          <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--sub)' }}> / 현재 주제 {countText(topic.current.total)}</span>
        </SummaryValue>
      ) : (
        <SummaryValue color="var(--sub)">{TOPIC_UNKNOWN}</SummaryValue>
      ))}
      {attempt && <SummaryNote warn>{attempt}</SummaryNote>}
    </SummaryItem>
  );
}
