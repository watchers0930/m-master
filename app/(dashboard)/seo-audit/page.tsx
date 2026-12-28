'use client';

// app/(dashboard)/seo-audit/page.tsx
// SEO 진단 — 화면 순서와 조합만 담당한다(조회·선택=hooks/, 표시=components/, 판정·집계=서버).
// 순서: 도메인 → 요약 → 기술 문제 → 키워드·순위 → 실행·이력

import { Suspense, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import type { DomainDTO } from '@/types/visibility';
import { DomainBar } from '../components/domain/DomainBar';
import { errorText } from './api';
import { KeywordSection } from './components/keywords/KeywordSection';
import { RunHistorySection } from './components/RunHistorySection';
import { RunStatusNotice } from './components/RunStatusNotice';
import { SeoGate, useSeoAccess } from './components/SeoGate';
import { SeoSummary } from './components/summary/SeoSummary';
import { TechnicalSection } from './components/TechnicalSection';
import { DEFAULT_MARKET } from './constants';
import { useDomains } from './hooks/use-domains';
import { SECTION_IDS, focusSection, useRunSection } from './hooks/use-run-section';
import { useAuditDetail } from './hooks/use-seo-audit';
import { useSeoOverview } from './hooks/use-seo-overview';
import { useSeoSelection } from './hooks/use-seo-selection';
import './seo-audit.css';

/** 게이트 내부 본문 — useSeoAccess(쓰기 권한)를 소비한다. */
function SeoAuditContent() {
  const { canWrite } = useSeoAccess();
  const requestedDomainId = useSearchParams().get('domainId'); // 다른 화면에서 넘어온 딥링크

  const domainsQuery = useDomains();
  const domains = useMemo(() => domainsQuery.data ?? [], [domainsQuery.data]);
  const selection = useSeoSelection(domains, requestedDomainId);
  const { domainId, activeAuditId, historyAuditId } = selection;
  const market = domains.find((d) => d.id === domainId)?.market ?? DEFAULT_MARKET;

  const overview = useSeoOverview(domainId);
  const detail = useAuditDetail(domainId, activeAuditId); // 진행 상태(폴링은 여기 하나)
  const run = useRunSection(domainId);
  const topic = overview.data?.topic;

  const handleCreatedDomain = (d: DomainDTO) => {
    void domainsQuery.refetch();
    selection.selectDomain(d.id);
  };
  const handleSelectHistory = (id: string) => {
    selection.selectHistory(id);
    focusSection(SECTION_IDS.technical);
  };
  const handleBackToLatest = () => {
    selection.clearHistory();
    focusSection(SECTION_IDS.technical); // 누른 버튼이 사라지므로 초점을 제목에 둔다
  };

  return (
    <>
      <DomainBar
        label="진단 대상 도메인"
        domains={domains}
        loading={domainsQuery.isPending}
        error={errorText(domainsQuery.error)}
        selectedId={domainId}
        defaultMarket={market}
        onSelect={selection.selectDomain}
        onRetry={() => { void domainsQuery.refetch(); }}
        onCreated={handleCreatedDomain}
      />

      {domainId && (
        <>
          <SeoSummary domainId={domainId} query={overview} canWrite={canWrite} onOpenSettings={run.openSettings} />
          <RunStatusNotice audit={detail.query.data ?? null} error={errorText(detail.query.error ?? selection.history.error)} />
          <TechnicalSection domainId={domainId} overview={overview} historyAuditId={historyAuditId} onBackToLatest={handleBackToLatest} />
          <KeywordSection
            key={domainId} // 도메인 전환 시 선택·입력·멱등키 상태 초기화
            domainId={domainId}
            topic={topic?.state === 'ok' ? topic.data : null}
            canWrite={canWrite}
            onAudit={selection.applyAudit}
          />
          <RunHistorySection
            domainId={domainId} market={market} canWrite={canWrite}
            selection={selection} detail={detail} run={run} onSelectHistory={handleSelectHistory}
          />
        </>
      )}
    </>
  );
}

export default function SeoAuditPage() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div>
        <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>SEO 진단</h1>
        <p style={{ fontSize: 12, color: 'var(--sub)', marginTop: 2 }}>
          검색 유입과 기술 문제, 키워드 순위를 기준 날짜와 함께 확인합니다
        </p>
      </div>

      <SeoGate>
        <Suspense fallback={null}>
          <SeoAuditContent />
        </Suspense>
      </SeoGate>
    </div>
  );
}
