'use client';

// 일별 세션 선 그래프 + 활동 표시. 축·선·키보드 조작은 공용 DailyLinePlot이 맡는다.
// 읽는 방법 3가지: 마우스·터치 이동, 키보드 좌우 화살표, 아래 '날짜별 수치' 표.
import { useMemo, useState, type ReactNode } from 'react';
import { AXIS_WIDTH, DailyLinePlot } from '@/components/charts/DailyLinePlot';
import type { DailySessions } from '@/types/marketing-performance';
import { ActivityDateButtons, ActivityTicks } from './ActivityDates';
import { activityCountText, num, type ActivityCoverage } from './performance-text';

interface Props {
  points: DailySessions[];
  /** 날짜 → 활동 수. 활동을 아직 모르면 빈 Map */
  activityCounts: Map<string, number>;
  /** 활동을 빠짐없이 불러왔는가. 아니면 수를 확정값처럼 쓰지 않는다 */
  coverage: ActivityCoverage;
  selectedDate: string | null;
  onSelectDate: (date: string | null) => void;
}

const sessionsText = (n: number | null) => (n === null ? '확인 불가' : num(n));

function DataTable({ points, activityCounts, coverage }: Pick<Props, 'points' | 'activityCounts' | 'coverage'>) {
  return (
    <details style={{ fontSize: 12 }}>
      <summary style={{ cursor: 'pointer', color: 'var(--sub)' }}>날짜별 수치</summary>
      <div className="table-scroll" style={{ maxHeight: 260, marginTop: 6 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ textAlign: 'right' }}>
              <th scope="col" style={{ padding: 6, textAlign: 'left' }}>날짜</th><th scope="col" style={{ padding: 6 }}>세션</th><th scope="col" style={{ padding: 6 }}>활동</th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.date} style={{ borderTop: '1px solid var(--n100)', textAlign: 'right' }}>
                <th scope="row" style={{ padding: 6, textAlign: 'left', fontWeight: 500 }}>{p.date}</th>
                <td style={{ padding: 6 }}>{sessionsText(p.sessions)}</td>
                <td style={{ padding: 6 }}>{activityCountText(activityCounts.get(p.date), coverage)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** 고른 날짜는 여기에만 둔다 — 포인터가 움직여도 활동 버튼과 날짜별 표는 다시 그리지 않는다. children은 글자와 그래프 사이의 활동 눈금 */
function SessionsPlot({ points, activityCounts, coverage, children }: Pick<Props, 'points' | 'activityCounts' | 'coverage'> & { children: ReactNode }) {
  const [active, setActive] = useState<number | null>(null);
  const line = useMemo(() => points.map((p) => ({ date: p.date, value: p.sessions })), [points]);
  const unknown = useMemo(() => line.filter((p) => p.value === null).length, [line]);
  const index = active !== null && active < points.length ? active : null; // 기간이 짧아진 직후의 옛 위치 방지
  const shown = index === null ? null : points[index];

  return (
    <>
      <p style={{ fontSize: 12, color: 'var(--sub)', minHeight: 18 }}>
        {shown
          ? <><strong style={{ color: 'var(--text)' }}>세션 {sessionsText(shown.sessions)}</strong> · {shown.date} · 활동 {activityCountText(activityCounts.get(shown.date), coverage)}</>
          : <>날짜 위에 올리면 수치가 보입니다. 그래프 위 짧은 막대는 활동이 있는 날입니다.{unknown > 0 && ` 회색은 확인할 수 없는 날(${unknown}일)입니다.`}</>}
      </p>
      {children}
      <DailyLinePlot
        points={line} label="세션" active={index} onActive={setActive}
        describe={(i) => `${points[i].date} 세션 ${sessionsText(points[i].sessions)}`}
      />
    </>
  );
}

export function DailySessionsChart(props: Props) {
  const { points, activityCounts, coverage, selectedDate } = props;
  if (points.length === 0) return <p style={{ fontSize: 12, color: 'var(--sub)' }}>표시할 날짜가 없습니다.</p>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <SessionsPlot points={points} activityCounts={activityCounts} coverage={coverage}>
        <div style={{ marginLeft: AXIS_WIDTH }}><ActivityTicks points={points} activityCounts={activityCounts} selectedDate={selectedDate} /></div>
      </SessionsPlot>
      <ActivityDateButtons {...props} />
      <DataTable points={points} activityCounts={activityCounts} coverage={coverage} />
    </div>
  );
}
