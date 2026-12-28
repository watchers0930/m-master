'use client';

// app/(dashboard)/visibility/page.tsx
// AI 가시성 — 화면 순서와 조합만 담당한다(조회·범위는 hooks, 판정·집계는 서버).
// 순서: 필터·범위 → 판정과 AI 유입 → 질문별 표 → 출처와 할 일 → 경쟁사·추세·인용 상세 → 수집 관리

import { Suspense, useState } from 'react';
import './visibility.css';
import { CollapsibleSection } from '../components/CollapsibleSection';
import { QueryArea } from '../analytics/components/DataBlockState';
import { kstToday } from '../analytics/components/performance-text';
import { AiInflowCard } from './components/AiInflowCard';
import { CitationList } from './components/CitationList';
import { CompetitorCompare } from './components/CompetitorCompare';
import { NextAction } from './components/NextAction';
import { QueryListNotice } from './components/QueryListNotice';
import { QueryManager } from './components/QueryManager';
import { QuestionTable } from './components/QuestionTable';
import { ScopeNotice } from './components/ScopeNotice';
import { SourceRanking } from './components/SourceRanking';
import { SovTrendChart } from './components/SovTrendChart';
import { VerdictSection } from './components/VerdictSection';
import { VisibilityFilters } from './components/VisibilityFilters';
import { VisibilityGate } from './components/VisibilityGate';
import { useQuestionList } from './hooks/use-question-list';
import { useVisibilityOverview } from './hooks/use-visibility-overview';
import { useVisibilityScope } from './hooks/use-visibility-scope';
import { extendToToday, inflowPeriod } from './visibility-text';

function VisibilityPageInner() {
  const list = useQuestionList();
  const scope = useVisibilityScope(list.queries, list.complete);
  const { filters, domain } = scope;
  const overviewQuery = useVisibilityOverview(filters, scope.ready);
  // 도메인을 확인하는 동안에는 캐시에 남은 전체 범위 수치를 보여주지 않는다
  const overview = scope.ready ? overviewQuery.data : undefined;
  const area = {
    data: overview,
    error: scope.domainError ?? (scope.ready ? overviewQuery.error : null),
    isFetching: scope.domainError ? scope.domainRetry.busy : overviewQuery.isFetching,
    refetch: scope.domainError ? scope.domainRetry.run : overviewQuery.refetch,
  };
  // AI 유입은 요약과 서로 막지 않는다. 기간을 직접 골랐으면 첫 응답(실패 포함)까지만 기다린다
  const showInflow = !!overview || (scope.ready && (!filters.range || overviewQuery.isFetched));
  const inflow = inflowPeriod(overview?.filters, !!filters.range);

  const [ga4DomainId, setGa4DomainId] = useState<string | null>(null);
  const [citationsOpen, setCitationsOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState<boolean | null>(null);
  // 필터에서는 지금 범위에 맞는 질문이 나올 때까지, 수집 관리에서는 한 페이지씩 불러온다
  const loadMoreInScope = () => { void list.loadMore(scope.inScope); };
  const loadMore = () => { void list.loadMore(); };

  return (
    <div className="vis-page">
      <div>
        <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>AI 가시성</h1>
        <p style={{ fontSize: 12, color: 'var(--sub)', marginTop: 2 }}>AI가 어떤 질문에서 브랜드를 언급하고 인용하는지, 어디서 빠지는지 확인합니다</p>
      </div>

      <VisibilityGate>
        <VisibilityFilters
          value={filters} range={filters.range ?? overview?.filters ?? null} customRange={!!filters.range}
          queries={scope.scopedQueries} hasMore={list.hasMore} loadingMore={list.loadingMore} onLoadMore={loadMoreInScope}
          notice={list.notice && <QueryListNotice notice={list.notice} onRefresh={list.refresh} onLoadMore={loadMoreInScope} />}
          onChange={scope.update} onRangeChange={scope.setRange}
        />
        <ScopeNotice
          overview={overview} domainUrl={domain?.url ?? null} domainMissing={scope.domainMissing} queryText={scope.selectedQuery?.query ?? null}
          onExtendToToday={(from) => scope.setRange(extendToToday(from, kstToday()))}
        />

        <QueryArea query={area}>{(data) => <VerdictSection verdict={data.verdict} groups={data.groups} />}</QueryArea>
        {showInflow && (
          <AiInflowCard
            days={inflow.days} periodMatch={inflow.match}
            domainId={domain?.id ?? null} ga4DomainId={ga4DomainId} onGa4DomainChange={setGa4DomainId}
          />
        )}

        {overview && (
          <>
            <QuestionTable groups={overview.groups} engines={overview.engines} questions={overview.questions} questionsTruncated={overview.questionsTruncated} />
            <div className="vis-host">
              <div className="vis-sources">
                <SourceRanking sources={overview.sources} />
                <NextAction action={overview.action} />
              </div>
            </div>
            <CompetitorCompare competitors={overview.competitors} />
            <SovTrendChart trend={overview.trend} from={overview.filters.from} to={overview.filters.to} />
            <CitationList
              filters={{
                market: overview.filters.market, queryId: overview.filters.queryId, domainId: overview.filters.domainId,
                engine: overview.filters.engine, from: overview.filters.from, to: overview.filters.to,
              }}
              open={citationsOpen} onOpenChange={setCitationsOpen}
            />
          </>
        )}

        <CollapsibleSection
          id="vis-manage" title="수집 관리" summary="추적 질문 추가·수정·즉시 수집"
          open={manageOpen ?? (list.empty || !!list.error)} onOpenChange={setManageOpen}
        >
          <QueryManager
            queries={list.queries} loading={list.loading} error={list.error?.message ?? null}
            notice={list.notice} defaultMarket={filters.market} onRetry={list.refresh} engineCosts={list.engineCosts}
            hasMore={list.hasMore} loadingMore={list.loadingMore} onLoadMore={loadMore}
            onCreated={() => setManageOpen(true)} onDeleted={scope.forget}
          />
        </CollapsibleSection>
      </VisibilityGate>
    </div>
  );
}

export default function VisibilityPage() {
  // useSearchParams 는 Suspense 경계가 필요하다(Next.js app router).
  return (
    <Suspense fallback={null}>
      <VisibilityPageInner />
    </Suspense>
  );
}
