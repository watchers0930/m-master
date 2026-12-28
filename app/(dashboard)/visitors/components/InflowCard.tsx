'use client';

// 유입 — 로그인하고 돌아온 방문(구글·네이버 로그인 화면이 출처로 잡힌 것)을 빼고 출처를 보여준다. 뺀 수는 따로 밝힌다.
import { Ga4BlockView } from '@/components/ga4/Ga4BlockState';
import type { VisitorInflow, VisitorScopeInfo, VisitorsData } from '@/types/visitors';
import { Ga4Meta } from '../../analytics/components/BlockMeta';
import { SectionCard } from '../../analytics/components/SectionCard';
import { NO_RECORD, num, PARTIAL_NOTE, percent } from '../visitors-text';
import { LoginReturnDetails } from './LoginReturnDetails';
import { Note, VisitTable } from './VisitTable';

function Inflow({ data, scope }: { data: VisitorInflow; scope: VisitorScopeInfo }) {
  const { loginReturn } = data;
  return (
    <>
      {data.rows.length === 0 ? <Note>{NO_RECORD}</Note> : (
        <VisitTable
          caption="출처와 매체별 세션(로그인 복귀 제외)" minWidth={280} columns={['출처 / 매체', '세션', '비중']}
          rows={data.rows.map((row) => ({
            key: JSON.stringify([row.source, row.medium]), head: `${row.source} / ${row.medium}`, cells: [num(row.sessions), percent(row.share)],
          }))}
        />
      )}
      {data.otherSessions !== 0 && <Note>표시하지 않은 출처 {num(data.otherSessions)}세션</Note>}
      <p style={{ fontSize: 12, color: 'var(--text)' }}>
        <strong>로그인 복귀 {num(loginReturn.sessions)}세션</strong>(전체의 {percent(loginReturn.shareOfTotal)})
      </p>
      <LoginReturnDetails data={loginReturn} scope={scope} partial={data.partial} />
    </>
  );
}

export function InflowCard({ data, onRetry }: { data: VisitorsData; onRetry: () => void }) {
  const block = data.inflow;
  const ok = block.state === 'ok' ? block.data : null;
  return (
    <SectionCard title="유입" desc={ok ? `로그인 복귀를 뺀 ${num(ok.baseSessions)}세션 기준` : undefined}>
      <Ga4BlockView block={block} onRetry={onRetry} render={(inflow) => <Inflow data={inflow} scope={data.scope} />} />
      <Ga4Meta block={block} range={data.scope.current} notes={ok?.partial ? [PARTIAL_NOTE] : []} />
    </SectionCard>
  );
}
