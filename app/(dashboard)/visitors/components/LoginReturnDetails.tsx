'use client';

// 접힌 '로그인 복귀 진단' — 구글·네이버 로그인 화면이 출처로 잡힌 세션의 날짜별 추이와 첫 페이지. 원인은 단정하지 않는다.
import { useMemo, useState } from 'react';
import { DailyLinePlot } from '@/components/charts/DailyLinePlot';
import type { LoginReturn, VisitorScopeInfo } from '@/types/visitors';
import { dailyText, LOGIN_RETURN_LIMITS, NO_LANDING, NO_RECORD, num, PARTIAL_NOTE, rangeText } from '../visitors-text';
import { Note, VisitTable } from './VisitTable';

type Source = LoginReturn['bySource'][number];

function SourceTrend({ name, daily }: { name: string; daily: Source['daily'] }) {
  const [active, setActive] = useState<number | null>(null);
  const line = useMemo(() => daily.map((d) => ({ date: d.date, value: d.sessions })), [daily]);
  if (daily.length === 0) return <Note>날짜별 수치를 확인할 수 없습니다</Note>;
  const index = active !== null && active < daily.length ? active : null;
  const unknown = daily.filter((d) => d.sessions === null).length;
  const describe = (i: number) => `${daily[i].date} · 세션 ${dailyText(daily[i].sessions)}`;
  return (
    <>
      <p style={{ fontSize: 12, color: 'var(--sub)', minHeight: 18 }}>
        {index !== null ? <strong style={{ color: 'var(--text)' }}>{describe(index)}</strong> : `날짜별 세션${unknown > 0 ? ` · 회색은 확인할 수 없는 날(${unknown}일)` : ''}`}
      </p>
      <DailyLinePlot points={line} label={`${name} 세션`} active={index} onActive={setActive} describe={describe} />
    </>
  );
}

/** 출처 합·날짜별 값·첫 페이지가 모두 0으로 확인된 경우만 '기록 없음'이다. 합계만 0이면 나머지 보고서와 어긋난 것일 수 있다 */
function confirmedEmpty({ sessions, daily, landings }: Source, partial: boolean): boolean {
  return !partial && sessions === 0 && landings.length === 0 && daily.length > 0 && daily.every((d) => d.sessions === 0);
}

function SourcePanel({ item, partial }: { item: Source; partial: boolean }) {
  const dailySum = item.daily.reduce((sum, d) => sum + (d.sessions ?? 0), 0);
  return (
    <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <h3 style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)', overflowWrap: 'anywhere' }}>{item.source} / {item.medium} · {num(item.sessions)}세션</h3>
      {confirmedEmpty(item, partial) ? <Note>{NO_RECORD}</Note> : (
        <>
          {partial && <Note>{PARTIAL_NOTE}</Note>}
          {dailySum !== item.sessions && <Note>출처 합계 {num(item.sessions)}세션과 날짜별 합계 {num(dailySum)}세션이 다릅니다</Note>}
          <SourceTrend name={item.source} daily={item.daily} />
          {item.landings.length === 0 ? <Note>첫 페이지별 수치를 확인할 수 없습니다</Note> : (
            <VisitTable
              caption={`${item.source} 복귀의 첫 페이지 상위 5개`} columns={['첫 페이지(상위 5개)', '세션']}
              rows={item.landings.map((l, i) => ({ key: `${i}:${l.path ?? ''}`, head: l.path ?? NO_LANDING, cells: [num(l.sessions)] }))}
            />
          )}
        </>
      )}
    </div>
  );
}

export function LoginReturnDetails({ data, scope, partial }: { data: LoginReturn; scope: VisitorScopeInfo; partial: boolean }) {
  return (
    <details style={{ fontSize: 12 }}>
      <summary style={{ cursor: 'pointer', color: 'var(--sub)' }}>로그인 복귀 진단</summary>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 8 }}>
        <Note>{LOGIN_RETURN_LIMITS}</Note>
        <Note>{rangeText(scope.current)} · {scope.excludeInternal ? '내부·테스트 화면으로 시작한 세션 제외' : '내부·테스트 화면 포함'}</Note>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 20 }}>
          {data.bySource.map((item) => <SourcePanel key={item.source} item={item} partial={partial} />)}
        </div>
      </div>
    </details>
  );
}
