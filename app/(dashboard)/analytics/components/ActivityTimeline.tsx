'use client';

// 일별 세션 그래프 + 활동 목록 + 등록. 그래프(GA4)와 활동(DB)은 따로 조회해 한쪽이 실패해도 다른 쪽은 보인다.
import { useMemo, useState } from 'react';
import { Ga4BlockView } from '@/components/ga4/Ga4BlockState';
import type { ActivitiesData, PerformanceDaily, PerformanceDays } from '@/types/marketing-performance';
import { ActivityForm } from './ActivityForm';
import { ActivityList } from './ActivityList';
import { BlockMeta, Ga4Meta } from './BlockMeta';
import { DailySessionsChart } from './DailySessionsChart';
import { QueryArea, type QueryLike } from './DataBlockState';
import { SectionCard } from './SectionCard';
import type { ActivityCoverage } from './performance-text';

interface Props { days: PerformanceDays; daily: QueryLike<PerformanceDaily>; activities: QueryLike<ActivitiesData> }

export function ActivityTimeline({ days, daily, activities }: Props) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedIn, setSelectedIn] = useState(days); // 위 선택이 속한 기간
  const items = activities.data?.items;
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items ?? []) map.set(item.date, (map.get(item.date) ?? 0) + 1);
    return map;
  }, [items]);
  const coverage: ActivityCoverage = !activities.data ? 'unknown' : activities.data.truncated ? 'truncated' : 'complete';

  // 기간을 바꾸거나 그날의 마지막 활동이 사라지면 선택 자체를 지운다(가리기만 하면 나중에 예고 없이 되살아난다).
  // 렌더 중 상태 조정 — effect로 하면 옛 선택이 한 번 그려진다.
  if (selectedIn !== days) {
    setSelectedIn(days);
    setSelectedDate(null);
  } else if (selectedDate && items && !counts.has(selectedDate)) {
    setSelectedDate(null);
  }

  return (
    <SectionCard title="일별 유입과 활동" desc="활동과 유입의 인과관계를 뜻하지 않습니다">
      <QueryArea query={daily}>
        {({ daily: block, period }) => (
          <>
            <Ga4BlockView
              block={block} onRetry={() => { void daily.refetch(); }}
              render={(points) => <DailySessionsChart points={points} activityCounts={counts} coverage={coverage} selectedDate={selectedDate} onSelectDate={setSelectedDate} />}
            />
            <Ga4Meta block={block} range={period.current} />
          </>
        )}
      </QueryArea>
      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <QueryArea query={activities}>
          {(data) => (
            <>
              <ActivityList data={data} selectedDate={selectedDate} onClearDate={() => setSelectedDate(null)} />
              <BlockMeta source="발행 기록 + 직접 등록(도메인 구분 없음)" range={data.range} notes={['오늘 활동은 목록에만 보입니다. 그래프는 어제까지입니다']} />
            </>
          )}
        </QueryArea>
      </div>
      <ActivityForm days={days} listed={activities.data} />
    </SectionCard>
  );
}
