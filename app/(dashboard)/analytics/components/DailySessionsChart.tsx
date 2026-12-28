'use client';

// 일별 세션 선 그래프(SVG) + 활동 표시. 확인할 수 없는 날(null)은 선을 끊고 회색으로 칠한다(0으로 그리지 않음).
// 읽는 방법 3가지: 마우스·터치 이동, 키보드 좌우 화살표, 아래 '날짜별 수치' 표.
import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { DailySessions } from '@/types/marketing-performance';
import { ActivityDateButtons, ActivityTicks } from './ActivityDates';
import { activityCountText, num, shortDate, type ActivityCoverage } from './performance-text';

const HEIGHT = 160;
const AXIS_WIDTH = 40;
const LABELS = 5; // 가로축 날짜 글자 수

interface Props {
  points: DailySessions[];
  /** 날짜 → 활동 수. 활동을 아직 모르면 빈 Map */
  activityCounts: Map<string, number>;
  /** 활동을 빠짐없이 불러왔는가. 아니면 수를 확정값처럼 쓰지 않는다 */
  coverage: ActivityCoverage;
  selectedDate: string | null;
  onSelectDate: (date: string | null) => void;
}

/** 0·중간·최대 눈금이 모두 정수로 떨어지는 간격 */
function tickStep(max: number): number {
  const half = Math.max(1, max / 2);
  const base = 10 ** Math.floor(Math.log10(half));
  return ([1, 2, 5, 10].find((k) => k * base >= half) ?? 10) * base;
}

/** null에서 끊긴 구간별 선 좌표. 가로 0~n(칸), 세로 0~1 */
function linePaths(points: DailySessions[], top: number): string[] {
  const paths: string[] = [];
  let run: string[] = [];
  const flush = () => { if (run.length > 0) paths.push(`M${run.join('L')}`); run = []; };
  points.forEach((p, i) => {
    if (p.sessions === null) flush();
    else run.push(`${i + 0.5} ${1 - p.sessions / top}`);
  });
  flush();
  return paths;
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

function Plot({ points, top, active, onActive }: { points: DailySessions[]; top: number; active: number | null; onActive: (i: number | null) => void }) {
  const n = points.length;
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width > 0) onActive(Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * n))));
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const from = active ?? n - 1;
    const next = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: n - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    onActive(Math.min(n - 1, Math.max(0, next)));
  };
  const current = active === null ? null : points[active];
  const lonely = (i: number) => points[i].sessions !== null && (points[i - 1]?.sessions ?? null) === null && (points[i + 1]?.sessions ?? null) === null;
  const dot = (i: number, value: number) => (
    <span key={i} aria-hidden="true" style={{ position: 'absolute', left: `${((i + 0.5) / n) * 100}%`, top: `${(1 - value / top) * 100}%`, width: 10, height: 10, borderRadius: '50%', background: 'var(--blue-400)', border: '2px solid var(--surface)', transform: 'translate(-50%, -50%)', pointerEvents: 'none' }} />
  );
  return (
    <div
      role="slider" tabIndex={0} aria-label="일별 세션. 좌우 화살표로 날짜를 옮깁니다"
      aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={active ?? n - 1}
      aria-valuetext={`${(current ?? points[n - 1]).date} 세션 ${sessionsText((current ?? points[n - 1]).sessions)}`}
      onPointerMove={move} onPointerDown={move} onPointerLeave={() => onActive(null)}
      onKeyDown={key} onFocus={() => { if (active === null) onActive(n - 1); }} onBlur={() => onActive(null)}
      style={{ position: 'relative', flex: 1, minWidth: 0, height: HEIGHT, touchAction: 'pan-y' }}
    >
      <svg aria-hidden="true" width="100%" height="100%" viewBox={`0 0 ${n} 1`} preserveAspectRatio="none" style={{ display: 'block', overflow: 'visible' }}>
        {points.map((p, i) => p.sessions === null && <rect key={p.date} x={i} y={0} width={1} height={1} fill="var(--n100)" />)}
        {[0, 0.5, 1].map((y) => <line key={y} x1={0} x2={n} y1={y} y2={y} stroke="var(--n100)" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
        {linePaths(points, top).map((d) => (
          <path key={d} d={d} fill="none" stroke="var(--blue-400)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        ))}
        {active !== null && <line x1={active + 0.5} x2={active + 0.5} y1={0} y2={1} stroke="var(--n400)" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
      </svg>
      {points.map((p, i) => (lonely(i) && p.sessions !== null && i !== active ? dot(i, p.sessions) : null))}
      {active !== null && current && current.sessions !== null && dot(active, current.sessions)}
    </div>
  );
}

export function DailySessionsChart(props: Props) {
  const { points, activityCounts, coverage, selectedDate } = props;
  const [active, setActive] = useState<number | null>(null);
  if (points.length === 0) return <p style={{ fontSize: 12, color: 'var(--sub)' }}>표시할 날짜가 없습니다.</p>;

  const step = tickStep(Math.max(0, ...points.map((p) => p.sessions ?? 0)));
  const unknown = points.filter((p) => p.sessions === null).length;
  const index = active !== null && active < points.length ? active : null; // 기간이 짧아진 직후의 옛 위치 방지
  const shown = index === null ? null : points[index];
  const labelIndexes = [...new Set(Array.from({ length: LABELS }, (_, i) => Math.round((i * (points.length - 1)) / (LABELS - 1))))];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <p style={{ fontSize: 12, color: 'var(--sub)', minHeight: 18 }}>
        {shown
          ? <><strong style={{ color: 'var(--text)' }}>세션 {sessionsText(shown.sessions)}</strong> · {shown.date} · 활동 {activityCountText(activityCounts.get(shown.date), coverage)}</>
          : <>날짜 위에 올리면 수치가 보입니다. 그래프 위 짧은 막대는 활동이 있는 날입니다.{unknown > 0 && ` 회색은 확인할 수 없는 날(${unknown}일)입니다.`}</>}
      </p>
      <div style={{ marginLeft: AXIS_WIDTH }}><ActivityTicks points={points} activityCounts={activityCounts} selectedDate={selectedDate} /></div>
      <div style={{ display: 'flex' }}>
        <div aria-hidden="true" style={{ width: AXIS_WIDTH, height: HEIGHT, paddingRight: 6, position: 'relative', fontSize: 11, color: 'var(--sub)' }}>
          {[2, 1, 0].map((k) => (
            <span key={k} style={{ position: 'absolute', right: 6, top: `${(1 - k / 2) * 100}%`, transform: 'translateY(-50%)' }}>{num(k * step)}</span>
          ))}
        </div>
        <Plot points={points} top={step * 2} active={index} onActive={setActive} />
      </div>
      <div aria-hidden="true" style={{ position: 'relative', height: 16, marginLeft: AXIS_WIDTH, fontSize: 11, color: 'var(--sub)' }}>
        {labelIndexes.map((i) => (
          <span key={i} style={{ position: 'absolute', left: `${((i + 0.5) / points.length) * 100}%`, transform: `translateX(${i === points.length - 1 ? '-85%' : '-50%'})`, whiteSpace: 'nowrap' }}>{shortDate(points[i].date)}</span>
        ))}
      </div>
      <ActivityDateButtons {...props} />
      <DataTable points={points} activityCounts={activityCounts} coverage={coverage} />
    </div>
  );
}
