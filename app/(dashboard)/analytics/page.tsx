'use client';

// 마케팅 성과 페이지 — 기간·도메인 상태와 화면 순서만 담당한다(조회는 hooks, 판정·집계는 서버).
// 순서: 판정 → 노출·유입·가입 단계·비용 → 출처별 기여 → 일별 유입과 활동 → 상세(콘텐츠 표·요일 히트맵)

import { useState } from 'react';
import { Ga4DomainSelect } from '@/components/ga4/Ga4DomainSelect';
import { useMarketingActivities } from '@/hooks/useMarketingActivities';
import { useMarketingDaily, useMarketingSources, useMarketingSummary } from '@/hooks/useMarketingPerformance';
import type { PerformanceDays } from '@/types/marketing-performance';
import { ActivityTimeline } from './components/ActivityTimeline';
import { ContentPerformanceTable } from './components/ContentPerformanceTable';
import { DowHeatmap } from './components/DowHeatmap';
import { SourceTable } from './components/SourceTable';
import { SummaryCards } from './components/SummaryCards';
import { VerdictCard } from './components/VerdictCard';

const PERIOD_OPTIONS: { value: PerformanceDays; label: string }[] = [
  { value: 7, label: '최근 7일' },
  { value: 30, label: '최근 30일' },
  { value: 90, label: '최근 90일' },
];

export default function AnalyticsPage() {
  const [days, setDays] = useState<PerformanceDays>(30);
  const [domainId, setDomainId] = useState<string | null>(null); // null = 서버 기본 GA4 도메인

  const summary = useMarketingSummary(days, domainId);
  const sources = useMarketingSources(days, domainId);
  const daily = useMarketingDaily(days, domainId);
  const activities = useMarketingActivities(days);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 1100 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div>
          <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>마케팅 성과</h1>
          <p style={{ fontSize: 12, color: 'var(--sub)', marginTop: 2 }}>가입이 늘었는지, 어디를 점검할지 확인합니다. 어제까지의 기록입니다</p>
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <Ga4DomainSelect value={domainId} onChange={setDomainId} />
          <div role="group" aria-label="기간" style={{ display: 'flex', gap: 6 }}>
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.value} type="button" aria-pressed={days === opt.value}
                className={`btn ${days === opt.value ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => setDays(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <VerdictCard query={summary} domainSelect={<Ga4DomainSelect value={domainId} onChange={setDomainId} />} />
      <SummaryCards summary={summary} sources={sources} />
      <SourceTable query={sources} />
      <ActivityTimeline days={days} daily={daily} activities={activities} />

      <h2 style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)', marginTop: 6 }}>상세</h2>
      <ContentPerformanceTable days={days} domainId={domainId} />
      <DowHeatmap domainId={domainId} />
    </div>
  );
}
