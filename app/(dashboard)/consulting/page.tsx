'use client';

// app/(dashboard)/consulting/page.tsx
// 마케팅 컨설팅 — 화면 순서와 조합만 담당한다. 조회·선택 상태=hooks/, 표시=components/, 판단·계산=서버(lib/consulting).
// 순서(설계 규칙 §5.1): 도메인 → 이번 주 판단 → AI 전략 제안(최신 시도 띠 → 생성 → 선택한 리포트 → 이력)

import { Suspense, useMemo } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import './print.css';
import { CollapsibleSection } from '../components/CollapsibleSection';
import { DomainBar } from '../components/domain/DomainBar';
import { errorMessage } from './api';
import { ConsultingGate, useConsultingAccess } from './components/ConsultingGate';
import { GenerationPanel } from './components/GenerationPanel';
import { LatestAttemptBanner } from './components/LatestAttemptBanner';
import { ReportArea } from './components/ReportArea';
import { ReportHistory } from './components/ReportHistory';
import { WeeklyReviewCard } from './components/weekly/WeeklyReviewCard';
import { useReportDetail, useReportHistory } from './hooks/use-consulting';
import { useConsultingDomain } from './hooks/use-consulting-domain';
import { usePrintReport } from './hooks/use-print-report';
import { useReportSelection } from './hooks/use-report-selection';
import { useWeeklyReview } from './hooks/use-weekly-review';
import { formatKst } from './weekly-text';

const COLUMN = { display: 'flex', flexDirection: 'column', gap: 14 } as const;

function Loading() {
  return <div className="card" role="status" style={{ padding: '28px 0', textAlign: 'center', fontSize: 12, color: 'var(--sub)' }}>불러오는 중…</div>;
}

/** 게이트 내부 본문 — useConsultingAccess(쓰기 권한)를 소비한다. */
function ConsultingContent() {
  const { canWrite } = useConsultingAccess();
  const searchParams = useSearchParams();
  const requestedDomainId = searchParams.get('domainId');
  const requestedReportId = searchParams.get('reportId');

  const domain = useConsultingDomain(requestedDomainId, requestedReportId);
  const domainId = domain.selectedId;

  const weekly = useWeeklyReview(domainId);
  const history = useReportHistory(domainId);
  const reports = useMemo(() => history.data?.pages.flatMap((p) => p.items) ?? [], [history.data]);
  const pins = history.data?.pages[0]?.pins ?? null; // 첫 페이지에만 있다

  const selection = useReportSelection({ domainId, requestedDomainId, requestedReportId, pins });
  const { activeId } = selection;
  const detail = useReportDetail(domainId, activeId);
  const { areaRef, printedAt, print } = usePrintReport();

  const selectDomain = (id: string) => {
    domain.select(id);
    selection.clear();
  };
  // 무엇이 인쇄될지 정해지기 전에는 막는다(이력 첫 페이지가 기본 리포트를 정한다)
  const printDisabled = weekly.isPending || (activeId ? detail.query.isPending : history.isPending);

  return (
    <div ref={areaRef} className="consulting-body" style={COLUMN}>
      <div className="no-print">
        <DomainBar label="컨설팅 대상 도메인" {...domain.bar} onSelect={selectDomain} onCreated={(d) => selectDomain(d.id)} />
      </div>

      {domainId && (
        <>
          <p className="print-only">
            도메인 {domain.url ?? '—'} · 인쇄 {formatKst(printedAt)} (한국 시간)
            {weekly.data && ` · 관측 기간 ${weekly.data.period.current.from} ~ ${weekly.data.period.current.to}`}
          </p>

          <WeeklyReviewCard query={weekly} onPrint={print} printDisabled={printDisabled} />

          <div style={{ marginTop: 6 }}>
            <h2 style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>AI 전략 제안(참고)</h2>
            <p style={{ fontSize: 12, color: 'var(--sub)', marginTop: 2 }}>가장 최근에 완료된 제안을 먼저 보여줍니다. 실행 전에 직접 검토하세요</p>
          </div>

          <LatestAttemptBanner attempt={pins?.latestAttempt ?? null} activeId={activeId} onSelect={selection.select} />

          {/* key: 도메인 전환 시 접힘 선택·예산 입력·에러를 초기화한다. 리포트 0건·이력 조회 실패면 열림(12-21) */}
          <div key={domainId} className="no-print">
            <CollapsibleSection
              id="consulting-run"
              title="새 전략 리포트 생성"
              summary="예산·채널 조건으로 새 리포트"
              autoOpen={(history.isSuccess && reports.length === 0) || history.isError}
            >
              <GenerationPanel
                domainId={domainId}
                market={domain.market}
                canWrite={canWrite}
                review={weekly.data ?? null}
                reviewLoading={weekly.isPending}
                reviewFailed={weekly.isError}
                onReport={selection.acceptReport}
                onPendingReport={selection.acceptPending}
              />
            </CollapsibleSection>
          </div>

          <ReportArea
            domainId={domainId}
            domainUrl={domain.url}
            activeId={activeId}
            detail={detail}
            history={{ isPending: history.isPending, isError: history.isError, hasReports: reports.length > 0 }}
            mayBeOtherDomain={!requestedDomainId && activeId === requestedReportId}
          />

          <div className="no-print">
            <ReportHistory
              reports={reports}
              loading={history.isPending}
              error={errorMessage(history.error)}
              hasMore={!!history.hasNextPage}
              fetchingMore={history.isFetchingNextPage}
              activeId={activeId}
              onSelect={selection.select}
              onLoadMore={() => history.fetchNextPage()}
              onRetry={() => history.refetch()}
            />
          </div>
        </>
      )}
    </div>
  );
}

export default function ConsultingPage() {
  return (
    <div className="consulting-print" style={COLUMN}>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>마케팅 컨설팅</h1>
          <p style={{ fontSize: 12, color: 'var(--sub)', marginTop: 2 }}>가입을 늘리기 위해 이번 주에 먼저 점검할 곳과 할 일을 확인합니다</p>
        </div>
        {/* 실행 보드(minteq F4) — 선택 도메인은 공용 저장소(selected-domain)로 이어진다 */}
        <Link href="/consulting/board" className="btn btn-ghost" style={{ marginLeft: 'auto' }}>실행 보드</Link>
      </div>

      <ConsultingGate>
        <Suspense fallback={<Loading />}><ConsultingContent /></Suspense>
      </ConsultingGate>
    </div>
  );
}
