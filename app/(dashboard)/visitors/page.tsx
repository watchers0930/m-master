'use client';

// 방문자 분석 페이지 — 화면 순서와 조회 상태만 담당한다(조회는 hooks, 집계는 서버, 문구는 visitors-text).
// 순서: 범위 → 요약 → 일별 추이 → 첫 페이지와 도달 → 인기 페이지 → 기기·브라우저 → 유입 → 표시하지 않는 항목

import { Ga4BlockState } from '@/components/ga4/Ga4BlockState';
import { Ga4DomainSelect } from '@/components/ga4/Ga4DomainSelect';
import { useVisitorsData } from '@/hooks/useVisitorsData';
import { useVisitorsScope } from '@/hooks/useVisitorsScope';
import { DailyTrendCard } from './components/DailyTrendCard';
import { DevicesCard } from './components/DevicesCard';
import { HiddenMetricsNote } from './components/HiddenMetricsNote';
import { InflowCard } from './components/InflowCard';
import { LandingTable } from './components/LandingTable';
import { ScopeBar } from './components/ScopeBar';
import { ScopeNotice } from './components/ScopeNotice';
import { SummaryCards } from './components/SummaryCards';
import { TopPagesTable } from './components/TopPagesTable';

export default function VisitorsPage() {
  const scope = useVisitorsScope();
  const { data, error, isFetching, refetch } = useVisitorsData(scope.period, scope.domainId, scope.excludeInternal);
  // 연달아 눌러도 진행 중인 요청을 취소하고 새로 보내지 않는다
  const retry = () => { void refetch({ cancelRefetch: false }); };

  // 재조회가 실패하면 이전 값을 함께 보여주지 않는다
  const shown = error ? undefined : data;
  // 연결 범위가 없으면 모든 블록이 같은 상태다 → 한 번만 안내한다
  const summary = shown?.summary;
  const noScope = summary && summary.state !== 'ok' && summary.state !== 'error' ? summary : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 1100 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div>
          <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>방문자 분석</h1>
          <p style={{ fontSize: 12, color: 'var(--sub)', marginTop: 2 }}>방문자가 어디로 들어와 무엇을 보고 가입 화면까지 갔는지 확인합니다. 오늘을 포함한 기록입니다</p>
        </div>
        <ScopeBar scope={scope} />
        {shown && !noScope && <ScopeNotice data={shown} />}
      </div>

      {!data && !error && (
        <div role="status" style={{ padding: 40, textAlign: 'center', color: 'var(--sub)', fontSize: 13 }}>GA4 데이터를 불러오는 중…</div>
      )}
      {error && (
        <div className="card" role="alert" style={{ padding: 24, gap: 10, alignItems: 'center', textAlign: 'center', fontSize: 12, color: '#b91c1c' }}>
          <span>방문자 데이터를 불러올 수 없습니다: {error.message}</span>
          <button type="button" className="btn btn-ghost" disabled={isFetching} onClick={retry}>{isFetching ? '불러오는 중…' : '다시 시도'}</button>
        </div>
      )}
      {shown && isFetching && <p role="status" style={{ fontSize: 12, color: 'var(--sub)' }}>다시 불러오는 중…</p>}

      {noScope && (
        <div className="card">
          <Ga4BlockState block={noScope} domainSelect={<Ga4DomainSelect value={scope.domainId} onChange={scope.setDomainId} />} />
        </div>
      )}
      {shown && !noScope && (
        <>
          <SummaryCards data={shown} onRetry={retry} />
          <DailyTrendCard data={shown} onRetry={retry} />
          <LandingTable data={shown} onRetry={retry} />
          <TopPagesTable data={shown} onRetry={retry} />
          <DevicesCard data={shown} onRetry={retry} />
          <InflowCard data={shown} onRetry={retry} />
          <HiddenMetricsNote />
        </>
      )}
    </div>
  );
}
