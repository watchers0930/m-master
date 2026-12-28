// app/(dashboard)/seo-audit/components/summary/FreshnessItem.tsx
// 마지막 완료 전체 진단의 신선도 + 정기 재진단 상태. 판정(14일)은 서버 값이다.
'use client';

import type { SourceFreshness } from '@/types/consulting-weekly';
import { errorText } from '../../api';
import { formatDate } from '../../constants';
import { useSeoReaudit } from '../../hooks/use-seo-reaudit';
import { freshnessText, newerAttemptText, reauditText } from '../../seo-text';
import { SummaryItem, SummaryNote, SummaryValue, type ItemState } from './SummaryItem';

interface Props {
  freshness: SourceFreshness | null;
  state: ItemState;
  canWrite: boolean;
  onOpenSettings: () => void;
  onRetry: () => void;
  retrying: boolean;
}

function ReauditLine({ canWrite, onOpenSettings }: Pick<Props, 'canWrite' | 'onOpenSettings'>) {
  const { query } = useSeoReaudit();
  // 조회 실패를 '꺼짐'으로 단정하지 않는다. 실패 뒤 남은 이전 값도 현재 값처럼 쓰지 않는다
  const text = query.isError ? '정기 재진단 설정 확인 실패' : query.data ? reauditText(query.data.days) : '정기 재진단 확인 중…';
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 8px', alignItems: 'center', fontSize: 12, color: 'var(--sub)' }}>
      <span title={errorText(query.error) ?? undefined}>{text}</span>
      {query.isError && (
        <button type="button" className="seo-link" disabled={query.isFetching} onClick={() => { void query.refetch(); }}>다시 확인</button>
      )}
      {canWrite
        ? <button type="button" className="seo-link" onClick={onOpenSettings}>설정으로 이동</button>
        : <span>Starter 플랜부터 설정 가능</span>}
    </div>
  );
}

export function FreshnessItem({ freshness, state, canWrite, onOpenSettings, onRetry, retrying }: Props) {
  const meta = freshness && freshnessText(freshness);
  const newer = freshness && newerAttemptText(freshness.newerAttempt);
  return (
    <SummaryItem
      title="기준일·신선도" source="SEO 전체 진단 · 14일을 넘기면 오래됨"
      state={state === 'ok' && freshness?.state === 'error' ? 'error' : state}
      basis={freshness?.observedAt ? `완료 ${formatDate(freshness.observedAt)}` : null}
      onRetry={onRetry} retrying={retrying}
      footer={<ReauditLine canWrite={canWrite} onOpenSettings={onOpenSettings} />}
    >
      {meta && <SummaryValue color={meta.color}>{meta.label}</SummaryValue>}
      {newer && <SummaryNote warn>{newer}</SummaryNote>}
    </SummaryItem>
  );
}
