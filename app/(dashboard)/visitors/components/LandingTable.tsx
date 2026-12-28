'use client';

// 첫 페이지별 세션과 가입 페이지 도달. 비율에는 항상 분자와 분모를 함께 적는다.
import { Ga4BlockView } from '@/components/ga4/Ga4BlockState';
import type { LandingRow, VisitorLandings, VisitorsData } from '@/types/visitors';
import { Ga4Meta } from '../../analytics/components/BlockMeta';
import { SectionCard } from '../../analytics/components/SectionCard';
import { NO_LANDING, NO_RECORD, NOT_MEASURABLE, num, percent, REACH_LIMITS, reachProblem } from '../visitors-text';
import { Note, VisitTable } from './VisitTable';

function reachCells({ reached, reachRate, sessions }: LandingRow): string[] {
  if (reached === null) return [NOT_MEASURABLE, NOT_MEASURABLE];
  return [num(reached), `${percent(reachRate)} (${num(reached)}/${num(sessions)})`];
}

function Landings({ data }: { data: VisitorLandings }) {
  const problem = reachProblem(data.reachState);
  if (data.totalSessions === 0) return <Note>{NO_RECORD}</Note>;
  return (
    <>
      <VisitTable
        caption="첫 페이지별 세션과 가입 페이지 도달" minWidth={460}
        columns={['첫 페이지', '세션', '도달 세션', '도달 비율']}
        rows={data.rows.map((row, i) => ({ key: `${i}:${row.path ?? ''}`, head: row.path ?? NO_LANDING, cells: [num(row.sessions), ...reachCells(row)] }))}
      />
      <Note>전체 {num(data.totalSessions)}세션 · 표시하지 않은 세션 {num(data.otherSessions)}</Note>
      <Note>가입 페이지 도달: {problem ?? REACH_LIMITS}</Note>
    </>
  );
}

export function LandingTable({ data, onRetry }: { data: VisitorsData; onRetry: () => void }) {
  return (
    <SectionCard title="첫 페이지와 가입 페이지 도달" desc="어느 화면으로 들어온 방문이 가입·로그인 화면까지 갔나(세션이 많은 순 20개까지)">
      <Ga4BlockView block={data.landings} onRetry={onRetry} render={(landings) => <Landings data={landings} />} />
      <Ga4Meta block={data.landings} range={data.scope.current} />
    </SectionCard>
  );
}
