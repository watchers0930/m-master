// app/(dashboard)/consulting/components/ReportArea.tsx
// 선택한 AI 리포트의 상세 영역: 선택 없음·로딩·오류·본문을 조합한다. 조회와 선택 상태는 hooks 가 맡는다.
'use client';

import type { ReactNode } from 'react';
import { ConsultingApiError, errorMessage } from '../api';
import type { UseReportDetailResult } from '../hooks/use-consulting';
import { Ga4ProvenanceCard } from './Ga4ProvenanceCard';
import { ReportBody } from './ReportBody';
import { ReportHeader } from './ReportHeader';

interface Props {
  domainId: string;
  domainUrl: string | null;
  activeId: string | null;
  detail: UseReportDetailResult;
  /** 기본 리포트를 고르는 이력 첫 페이지의 상태 */
  history: { isPending: boolean; isError: boolean; hasReports: boolean };
  /** 도메인 없이 ?reportId= 만 받은 리포트 — 404 면 다른 도메인 소유일 수 있다 */
  mayBeOtherDomain: boolean;
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="card" style={{ textAlign: 'center', padding: '28px 20px', gap: 4, fontSize: 12, color: 'var(--sub)' }}>
      {children}
    </div>
  );
}

const Loading = () => <Notice><p role="status">리포트를 불러오는 중…</p></Notice>;

function NoSelection({ history }: Pick<Props, 'history'>) {
  if (history.isPending) return <Loading />;
  // 이력을 못 읽은 것과 완료 리포트가 없는 것은 다르다.
  if (history.isError) {
    return (
      <Notice>
        <p className="print-only">선택한 AI 제안 없음</p>
        <p>리포트 이력을 불러오지 못해 최신 완료 제안을 찾지 못했습니다.</p>
        <p className="no-print">아래 이력에서 다시 시도하세요.</p>
      </Notice>
    );
  }
  return (
    <Notice>
      <p className="print-only">선택한 AI 제안 없음</p>
      <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>완료된 AI 제안이 없습니다</p>
      <p className="no-print">
        {history.hasReports
          ? '아래 이력에서 이전 시도를 확인하거나, 위의 ‘새 전략 리포트 생성’을 여세요.'
          : '위의 ‘새 전략 리포트 생성’에서 첫 제안을 만들 수 있습니다.'}
      </p>
    </Notice>
  );
}

export function ReportArea({ domainId, domainUrl, activeId, detail, history, mayBeOtherDomain }: Props) {
  const { query, pollExhausted, manualCheck } = detail;
  if (!activeId) return <NoSelection history={history} />;

  const report = query.data;
  const notFound = query.error instanceof ConsultingApiError && query.error.status === 404;
  return (
    <>
      {query.isError && (
        <Notice>
          <p role="alert" style={{ color: '#dc2626' }}>리포트를 불러오지 못했습니다.</p>
          <p>{errorMessage(query.error)}</p>
          {notFound && mayBeOtherDomain && <p>다른 도메인의 리포트일 수 있습니다. 상단에서 도메인을 바꿔 확인해 주세요.</p>}
          <div style={{ marginTop: 8 }}>
            <button type="button" className="btn btn-ghost" disabled={query.isFetching} onClick={() => { void query.refetch(); }}>다시 조회</button>
          </div>
        </Notice>
      )}
      {!query.isError && query.isPending && <Loading />}
      {report && (
        <>
          <ReportHeader
            report={report}
            domainUrl={domainUrl}
            pollExhausted={pollExhausted}
            onManualCheck={manualCheck}
            manualChecking={query.isFetching}
          />
          {report.ga4Provenance && <Ga4ProvenanceCard p={report.ga4Provenance} />}
          <ReportBody report={report} domainId={domainId} />
        </>
      )}
    </>
  );
}
