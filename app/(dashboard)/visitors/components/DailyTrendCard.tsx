'use client';

// 일별 추이 — 세션과 조회수를 버튼으로 바꿔 본다(단위가 달라 한 축에 겹치지 않는다). 날짜별 수치는 두 값을 함께 읽어 준다.
import { useMemo, useState } from 'react';
import { DailyLinePlot } from '@/components/charts/DailyLinePlot';
import { Ga4BlockView } from '@/components/ga4/Ga4BlockState';
import type { DailyVisit, VisitorsData } from '@/types/visitors';
import { Ga4Meta } from '../../analytics/components/BlockMeta';
import { SectionCard } from '../../analytics/components/SectionCard';
import { dailyText, NO_RECORD } from '../visitors-text';
import { Note, VisitTable } from './VisitTable';

type MetricKey = 'sessions' | 'views';
const METRICS: { key: MetricKey; label: string }[] = [{ key: 'sessions', label: '세션' }, { key: 'views', label: '조회수' }];

/** 고른 날짜는 여기에만 둔다 — 부모에 두면 포인터가 움직일 때마다 최대 365행의 표까지 다시 그린다 */
function TrendPlot({ points, metric }: { points: DailyVisit[]; metric: MetricKey }) {
  const [active, setActive] = useState<number | null>(null);
  const line = useMemo(() => points.map((p) => ({ date: p.date, value: p[metric] })), [points, metric]);
  const unknown = useMemo(() => line.filter((p) => p.value === null).length, [line]);

  const label = METRICS.find((m) => m.key === metric)!.label;
  const index = active !== null && active < points.length ? active : null; // 다시 조회해 점 수가 달라진 직후의 옛 위치 방지
  const describe = (i: number) => `${points[i].date} · 세션 ${dailyText(points[i].sessions)} · 조회수 ${dailyText(points[i].views)}`;

  return (
    <>
      <p style={{ fontSize: 12, color: 'var(--sub)', minHeight: 18 }}>
        {index !== null
          ? <strong style={{ color: 'var(--text)' }}>{describe(index)}</strong>
          : <>세로축은 {label}입니다. 날짜 위에 올리거나 좌우 화살표로 옮기면 수치가 보입니다.{unknown > 0 && ` 회색은 확인할 수 없는 날(${unknown}일)입니다.`}</>}
      </p>
      <DailyLinePlot points={line} label={label} active={index} onActive={setActive} describe={describe} />
    </>
  );
}

function Trend({ points }: { points: DailyVisit[] }) {
  const [metric, setMetric] = useState<MetricKey>('sessions');
  if (points.length === 0) return <Note>{NO_RECORD}</Note>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div role="group" aria-label="그래프 지표" style={{ display: 'flex', gap: 6 }}>
        {METRICS.map((m) => (
          <button key={m.key} type="button" aria-pressed={metric === m.key} className={`btn ${metric === m.key ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setMetric(m.key)}>{m.label}</button>
        ))}
      </div>
      <TrendPlot points={points} metric={metric} />
      <details style={{ fontSize: 12 }}>
        <summary style={{ cursor: 'pointer', color: 'var(--sub)' }}>날짜별 수치</summary>
        <VisitTable
          caption="날짜별 세션과 조회수" columns={['날짜', '세션', '조회수']} maxHeight={260}
          rows={points.map((p) => ({ key: p.date, head: p.date, cells: [dailyText(p.sessions), dailyText(p.views)] }))}
        />
      </details>
    </div>
  );
}

export function DailyTrendCard({ data, onRetry }: { data: VisitorsData; onRetry: () => void }) {
  return (
    <SectionCard title="일별 추이" desc="날짜별 세션과 페이지 조회수">
      <Ga4BlockView block={data.daily} onRetry={onRetry} render={({ points }) => <Trend points={points} />} />
      <Ga4Meta block={data.daily} range={data.scope.current} />
    </SectionCard>
  );
}
