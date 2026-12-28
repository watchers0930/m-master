// app/(dashboard)/seo-audit/components/TechnicalSection.tsx
// 기술 문제 — 기본은 요약과 같은 진단, 이력에서 고르면 그 진단. 결과가 없으면 다른 진단으로 대신하지 않는다.
'use client';

import type { SeoAuditDTO, SeoOverviewDTO } from '@/types/seo';
import type { QueryLike } from '../../analytics/components/DataBlockState';
import { SCOPE_LABELS, formatDate, hasTechnicalResult } from '../constants';
import { SECTION_IDS } from '../hooks/use-run-section';
import { useAuditSnapshot } from '../hooks/use-seo-audit';
import { LOAD_FAILED, NO_RECORD } from '../seo-text';
import { RetryLine } from './summary/SummaryItem';
import { TechnicalChecklist } from './TechnicalChecklist';
import { TechnicalScoreCard } from './TechnicalScoreCard';

interface Props {
  domainId: string;
  overview: QueryLike<SeoOverviewDTO>;
  /** 이력에서 직접 고른 진단. null 이면 요약의 최신 기술 결과 */
  historyAuditId: string | null;
  onBackToLatest: () => void;
}

function Message({ children }: { children: React.ReactNode }) {
  return <div className="card" style={{ padding: '24px 16px', fontSize: 12, color: 'var(--sub)' }}>{children}</div>;
}

function HistoryBanner({ audit, onBack }: { audit: SeoAuditDTO | undefined; onBack: () => void }) {
  return (
    <div role="status" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 12px', fontSize: 12, color: 'var(--text)' }}>
      <span>이력에서 선택한 진단{audit && `(${formatDate(audit.createdAt)} · ${SCOPE_LABELS[audit.scope]})`}</span>
      <button type="button" className="seo-link" onClick={onBack}>최신 결과로 돌아가기</button>
    </div>
  );
}

export function TechnicalSection({ domainId, overview, historyAuditId, onBackToLatest }: Props) {
  const latest = overview.data?.technical;
  const auditId = historyAuditId ?? (latest?.state === 'ok' ? latest.data.auditId : null);
  const detail = useAuditSnapshot(domainId, auditId);
  const audit = detail.data;

  const body = () => {
    if (!auditId) {
      if (latest?.state === 'none') return <Message>{NO_RECORD} — 완료한 기술 진단이 없습니다.</Message>;
      if (latest?.state === 'error' || overview.error) {
        return <Message><RetryLine message={LOAD_FAILED} onRetry={() => { void overview.refetch(); }} retrying={overview.isFetching} /></Message>;
      }
      return <Message><p role="status">불러오는 중…</p></Message>;
    }
    if (!audit) {
      return detail.error
        ? <Message><RetryLine message={`${LOAD_FAILED} — ${detail.error.message}`} onRetry={() => { void detail.refetch(); }} retrying={detail.isFetching} /></Message>
        : <Message><p role="status">불러오는 중…</p></Message>;
    }
    if (!hasTechnicalResult(audit)) return <Message>이 진단에는 기술 결과가 없습니다.</Message>;
    return (
      <>
        <TechnicalChecklist key={audit.id} checks={audit.checks} crawledPages={audit.crawledPages} />
        <TechnicalScoreCard audit={audit} />
      </>
    );
  };

  return (
    <section aria-labelledby={SECTION_IDS.technical} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <h2 id={SECTION_IDS.technical} tabIndex={-1} className="seo-heading seo-target">
        기술 문제
        {!historyAuditId && audit?.completedAt && <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--sub)' }}> 완료 {formatDate(audit.completedAt)}</span>}
      </h2>
      {historyAuditId && <HistoryBanner audit={audit} onBack={onBackToLatest} />}
      {body()}
    </section>
  );
}
