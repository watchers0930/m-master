'use client';

// 일별 값 하나를 그리는 선 그래프(SVG): 세로축 눈금 3개 + 선 + 가로축 날짜. 마우스·터치 이동과 좌우 화살표로 날짜를 고른다.
// 확인할 수 없는 날(null)은 선을 끊고 회색으로 칠한다(0으로 그리지 않음). 고른 날의 수치 글자는 부모가 보여준다.
import { memo, type KeyboardEvent, type PointerEvent } from 'react';

export interface LinePoint { date: string; value: number | null }

/** 세로축 글자 폭. 그래프 위에 무언가를 맞춰 놓을 때 왼쪽 여백으로 쓴다 */
export const AXIS_WIDTH = 40;
const HEIGHT = 160;
const LABELS = 5; // 가로축 날짜 글자 수

interface Props {
  /** 1개 이상. 고른 날만 바뀔 때는 같은 배열을 넘겨야 선을 다시 만들지 않는다 */
  points: LinePoint[];
  /** 지표명(예: 세션) */
  label: string;
  active: number | null;
  onActive: (index: number | null) => void;
  /** 화면 읽기 프로그램이 읽을 그날의 수치 */
  describe: (index: number) => string;
}

/** 0·중간·최대 눈금이 모두 정수로 떨어지는 간격 */
function tickStep(max: number): number {
  const half = Math.max(1, max / 2);
  const base = 10 ** Math.floor(Math.log10(half));
  return ([1, 2, 5, 10].find((k) => k * base >= half) ?? 10) * base;
}

/** null에서 끊긴 구간별 선 좌표. 가로 0~n(칸), 세로 0~1 */
function linePaths(points: LinePoint[], top: number): string[] {
  const paths: string[] = [];
  let run: string[] = [];
  const flush = () => { if (run.length > 0) paths.push(`M${run.join('L')}`); run = []; };
  points.forEach((p, i) => {
    if (p.value === null) flush();
    else run.push(`${i + 0.5} ${1 - p.value / top}`);
  });
  flush();
  return paths;
}

function Dot({ index, count, value, top }: { index: number; count: number; value: number; top: number }) {
  return (
    <span aria-hidden="true" style={{ position: 'absolute', left: `${((index + 0.5) / count) * 100}%`, top: `${(1 - value / top) * 100}%`, width: 10, height: 10, borderRadius: '50%', background: 'var(--blue-400)', border: '2px solid var(--surface)', transform: 'translate(-50%, -50%)', pointerEvents: 'none' }} />
  );
}

/** 고른 날과 무관한 층(회색 칸·눈금선·선·외딴 점). 포인터가 움직일 때마다 최대 365일치를 다시 만들지 않게 분리한다 */
const StaticLayer = memo(function StaticLayer({ points, top }: { points: LinePoint[]; top: number }) {
  const n = points.length;
  const missing = (i: number) => (points[i]?.value ?? null) === null;
  return (
    <>
      <svg aria-hidden="true" width="100%" height="100%" viewBox={`0 0 ${n} 1`} preserveAspectRatio="none" style={{ display: 'block', overflow: 'visible' }}>
        {points.map((p, i) => p.value === null && <rect key={p.date} x={i} y={0} width={1} height={1} fill="var(--n100)" />)}
        {[0, 0.5, 1].map((y) => <line key={y} x1={0} x2={n} y1={y} y2={y} stroke="var(--n100)" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
        {linePaths(points, top).map((d) => (
          <path key={d} d={d} fill="none" stroke="var(--blue-400)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      {points.map((p, i) => p.value !== null && missing(i - 1) && missing(i + 1) && <Dot key={p.date} index={i} count={n} value={p.value} top={top} />)}
    </>
  );
});

function Plot({ points, label, top, active, onActive, describe }: Props & { top: number }) {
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
  return (
    <div
      role="slider" tabIndex={0} aria-label={`일별 ${label}. 좌우 화살표로 날짜를 옮깁니다`}
      aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={active ?? n - 1} aria-valuetext={describe(active ?? n - 1)}
      onPointerMove={move} onPointerDown={move} onPointerLeave={() => onActive(null)}
      onKeyDown={key} onFocus={() => { if (active === null) onActive(n - 1); }} onBlur={() => onActive(null)}
      style={{ position: 'relative', flex: 1, minWidth: 0, height: HEIGHT, touchAction: 'pan-y' }}
    >
      <StaticLayer points={points} top={top} />
      {active !== null && <span aria-hidden="true" style={{ position: 'absolute', top: 0, bottom: 0, left: `${((active + 0.5) / n) * 100}%`, width: 1, background: 'var(--n400)', transform: 'translateX(-50%)', pointerEvents: 'none' }} />}
      {active !== null && current && current.value !== null && <Dot index={active} count={n} value={current.value} top={top} />}
    </div>
  );
}

export function DailyLinePlot(props: Props) {
  const { points } = props;
  const step = tickStep(Math.max(0, ...points.map((p) => p.value ?? 0)));
  const labelIndexes = [...new Set(Array.from({ length: LABELS }, (_, i) => Math.round((i * (points.length - 1)) / (LABELS - 1))))];
  return (
    <>
      <div style={{ display: 'flex' }}>
        <div aria-hidden="true" style={{ width: AXIS_WIDTH, height: HEIGHT, paddingRight: 6, position: 'relative', fontSize: 11, color: 'var(--sub)' }}>
          {[2, 1, 0].map((k) => (
            <span key={k} style={{ position: 'absolute', right: 6, top: `${(1 - k / 2) * 100}%`, transform: 'translateY(-50%)' }}>{(k * step).toLocaleString('ko-KR')}</span>
          ))}
        </div>
        <Plot {...props} top={step * 2} />
      </div>
      <div aria-hidden="true" style={{ position: 'relative', height: 16, marginLeft: AXIS_WIDTH, fontSize: 11, color: 'var(--sub)' }}>
        {labelIndexes.map((i) => (
          <span key={i} style={{ position: 'absolute', left: `${((i + 0.5) / points.length) * 100}%`, transform: `translateX(${i === points.length - 1 ? '-85%' : '-50%'})`, whiteSpace: 'nowrap' }}>{points[i].date.slice(5)}</span>
        ))}
      </div>
    </>
  );
}
