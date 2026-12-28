// app/(dashboard)/seo-audit/components/RunHistorySection.tsx
// 실행·이력 — 새 진단 실행과 정기 재진단(접기) → 진행 상태 → 진단 이력. 폴링은 여기로 넘어온 진행 상태 조회 하나뿐이다.
'use client';

import type { SeoAuditDTO } from '@/types/seo';
import type { Market } from '@/types/visibility';
import { CollapsibleSection } from '../../components/CollapsibleSection';
import { errorText } from '../api';
import { SECTION_IDS, type useRunSection } from '../hooks/use-run-section';
import type { UseAuditDetailResult } from '../hooks/use-seo-audit';
import type { useSeoSelection } from '../hooks/use-seo-selection';
import { LOAD_FAILED } from '../seo-text';
import { AuditHistory } from './AuditHistory';
import { AuditRunPanel } from './AuditRunPanel';
import { AuditStatus } from './AuditStatus';
import { ReauditSetting } from './ReauditSetting';
import { RetryLine } from './summary/SummaryItem';

interface Props {
  domainId: string;
  market: Market;
  canWrite: boolean;
  selection: ReturnType<typeof useSeoSelection>;
  detail: UseAuditDetailResult;
  run: ReturnType<typeof useRunSection>;
  onSelectHistory: (id: string) => void;
}

function StatusArea({ detail }: { detail: UseAuditDetailResult }) {
  const { query, pollExhausted, manualCheck } = detail;
  if (query.isError) {
    return (
      <div className="card" style={{ padding: '20px 16px' }}>
        <RetryLine message={`진단 상세를 ${LOAD_FAILED} — ${errorText(query.error)}`} onRetry={() => { void query.refetch(); }} retrying={query.isFetching} />
      </div>
    );
  }
  if (!query.data) return <p role="status" className="card" style={{ padding: '20px 16px', fontSize: 12, color: 'var(--sub)' }}>불러오는 중…</p>;
  return <AuditStatus audit={query.data} pollExhausted={pollExhausted} onManualCheck={manualCheck} manualChecking={query.isFetching} />;
}

export function RunHistorySection({ domainId, market, canWrite, selection, detail, run, onSelectHistory }: Props) {
  const { history, audits, activeAuditId, historyAuditId, applyAudit } = selection;
  const active: SeoAuditDTO | null = detail.query.data ?? null;
  const resumable = active && (active.status === 'pending' || active.status === 'partial') ? active : null;
  // 기록 0건·이력 조회 실패·재개할 진단이 있으면 자동으로 연다. 직접 여닫은 선택이 우선한다
  const autoOpen = (history.isSuccess && audits.length === 0) || history.isError || !!resumable;

  return (
    <section aria-labelledby="seo-run-title" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <h2 id="seo-run-title" className="seo-heading">실행·이력</h2>
      <CollapsibleSection
        id="seo-run" title="새 진단 실행" summary={canWrite ? '전체 진단 · 정기 재진단 설정' : '전체 진단'}
        open={run.choice ?? autoOpen} onOpenChange={run.setOpen}
      >
        <AuditRunPanel
          key={domainId} // 도메인 전환 시 폼·엔진·멱등키 상태 초기화
          domainId={domainId} market={market} canWrite={canWrite}
          resumable={resumable} selectedAuditId={activeAuditId} onAudit={applyAudit}
        />
        {canWrite && <ReauditSetting />}
      </CollapsibleSection>

      <div id={SECTION_IDS.status} tabIndex={-1} role="group" aria-label="진단 진행 상태" className="seo-target">
        {activeAuditId && <StatusArea detail={detail} />}
      </div>

      <AuditHistory
        audits={audits} loading={history.isPending} error={errorText(history.error)}
        hasMore={history.hasNextPage} fetchingMore={history.isFetchingNextPage}
        selectedId={historyAuditId} onSelect={onSelectHistory}
        onLoadMore={() => { void history.fetchNextPage(); }} onRetry={() => { void history.refetch(); }}
      />
    </section>
  );
}
