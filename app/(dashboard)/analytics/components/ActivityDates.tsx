// 그래프 위의 활동 표시(눈금)와, 날짜를 골라 활동 목록을 거르는 버튼 목록.
// 90일·모바일에서는 하루 폭이 몇 px뿐이라 그래프 위에 버튼을 두면 서로 가린다 → 누르는 곳은 줄바꿈되는 목록으로 분리한다.
import type { DailySessions } from '@/types/marketing-performance';
import { activityCountText, shortDate, type ActivityCoverage } from './performance-text';

interface Props {
  points: DailySessions[];
  activityCounts: Map<string, number>;
  selectedDate: string | null;
}

/** 활동이 있는 날의 위치만 보여준다. 누를 수 없다 */
export function ActivityTicks({ points, activityCounts, selectedDate }: Props) {
  return (
    <div aria-hidden="true" style={{ position: 'relative', height: 10 }}>
      {points.map((p, i) => activityCounts.has(p.date) && (
        <span
          key={p.date}
          style={{
            position: 'absolute', bottom: 0, left: `${((i + 0.5) / points.length) * 100}%`, transform: 'translateX(-50%)',
            width: 3, height: selectedDate === p.date ? 10 : 6, borderRadius: 1, background: selectedDate === p.date ? 'var(--blue-700)' : 'var(--blue-400)',
          }}
        />
      ))}
    </div>
  );
}

export function ActivityDateButtons({ points, activityCounts, selectedDate, coverage, onSelectDate }: Props & {
  coverage: ActivityCoverage; onSelectDate: (date: string | null) => void;
}) {
  const dates = points.map((p) => p.date).filter((d) => activityCounts.has(d)).reverse(); // 아래 활동 목록과 같은 최근순
  if (dates.length === 0) return null;
  return (
    <div role="group" aria-label="활동이 있는 날짜" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxHeight: 108, overflowY: 'auto', padding: 2 }}>
      {dates.map((date) => {
        const selected = selectedDate === date;
        const count = activityCountText(activityCounts.get(date), coverage);
        return (
          <button
            key={date} type="button" aria-pressed={selected} className={`btn ${selected ? 'btn-primary' : 'btn-ghost'}`}
            aria-label={`${date} 활동 ${count}, 목록에서 이 날짜만 보기`}
            onClick={() => onSelectDate(selected ? null : date)}
            style={{ minHeight: 28, padding: '4px 8px', flexShrink: 0 }}
          >
            {shortDate(date)} · {count}
          </button>
        );
      })}
    </div>
  );
}
