'use client';

// 사이트 행동 요약 — 세션·참여율·평균 세션 시간·가입 페이지 도달. 증감은 부호와 글자로만 적고 좋고 나쁨을 판정하지 않는다.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Ga4BlockView } from '@/components/ga4/Ga4BlockState';
import type { VisitorsData, VisitorSummary } from '@/types/visitors';
import { Ga4Meta } from '../../analytics/components/BlockMeta';
import { Metric, SectionCard } from '../../analytics/components/SectionCard';
import { changeText, comparisonNote, durationText, NOT_AVAILABLE, numOrDash, percent, REACH_LIMITS, reachProblem } from '../visitors-text';
import { Note } from './VisitTable';

function Tile({ label, value, children }: { label: string; value: string; children: ReactNode }) {
  return (
    <div style={{ minWidth: 0, padding: 12, borderRadius: 8, border: '1px solid var(--border)' }}>
      <Metric label={label} value={value} sub={children} />
    </div>
  );
}

function ReachTile({ summary }: { summary: VisitorSummary }) {
  const { reach, sessions, comparison } = summary;
  const problem = reachProblem(reach.state);
  if (problem) return <Tile label="가입 페이지 도달" value={NOT_AVAILABLE}>{problem}</Tile>;
  return (
    <Tile label="가입 페이지 도달" value={percent(reach.rate.current)}>
      <div>{numOrDash(sessions.current)}세션 중 {numOrDash(reach.reached.current)}세션</div>
      <div>{changeText(reach.rate, 'point', comparison)}</div>
      <div>이 중 로그인 복귀 출처 {numOrDash(reach.loginReturn)} · 회원가입 화면 {numOrDash(reach.signupScreen)}</div>
    </Tile>
  );
}

function Tiles({ summary }: { summary: VisitorSummary }) {
  const { sessions, engagementRate, averageSessionSeconds, comparison } = summary;
  const note = comparisonNote(summary);
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 12 }}>
        <Tile label="세션" value={numOrDash(sessions.current)}>{changeText(sessions, 'relative', comparison)}</Tile>
        <Tile label="참여율" value={percent(engagementRate.current)}>{changeText(engagementRate, 'point', comparison)}</Tile>
        <Tile label="평균 세션 시간" value={durationText(averageSessionSeconds.current)}>{changeText(averageSessionSeconds, 'relative', comparison)}</Tile>
        <ReachTile summary={summary} />
      </div>
      {note && <Note>{note}</Note>}
      {summary.reach.state === 'ok' && <Note>가입 페이지 도달: {REACH_LIMITS}</Note>}
    </>
  );
}

export function SummaryCards({ data, onRetry }: { data: VisitorsData; onRetry: () => void }) {
  return (
    <SectionCard title="사이트 행동 요약" desc="직전 같은 일수와 비교합니다">
      <Ga4BlockView block={data.summary} onRetry={onRetry} render={(summary) => <Tiles summary={summary} />} />
      <Ga4Meta block={data.summary} range={data.scope.current} />
      <Note>
        <Link href="/analytics" style={{ color: 'var(--blue-600)', fontWeight: 600 }}>가입 수와 출처별 가입은 마케팅 성과에서 확인</Link>
        {' '}· 기간과 도메인은 그 화면에서 다시 선택하세요
      </Note>
    </SectionCard>
  );
}
