'use client';

// 기기·브라우저별 세션과 비중(분모는 전체 세션).
import { Ga4BlockView } from '@/components/ga4/Ga4BlockState';
import type { ShareRow, VisitorDevices, VisitorsData } from '@/types/visitors';
import { Ga4Meta } from '../../analytics/components/BlockMeta';
import { SectionCard } from '../../analytics/components/SectionCard';
import { ShareBar } from '../../analytics/components/ShareBar';
import { deviceLabel, NO_RECORD, num, percent } from '../visitors-text';
import { Note } from './VisitTable';

function ShareList({ title, rows, other }: { title: string; rows: ShareRow[]; other: number }) {
  return (
    <div style={{ minWidth: 0 }}>
      <h3 style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)', marginBottom: 8 }}>{title}</h3>
      <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12 }}>
        {rows.map((row) => (
          <li key={row.label}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 3 }}>
              <span style={{ overflowWrap: 'anywhere' }}>{deviceLabel(row.label)}</span>
              <span style={{ flexShrink: 0 }}><strong>{percent(row.share)}</strong> <span style={{ color: 'var(--sub)' }}>{num(row.sessions)}세션</span></span>
            </div>
            <ShareBar ratio={row.share} />
          </li>
        ))}
      </ul>
      {other !== 0 && <Note>기타 {num(other)}세션</Note>}
    </div>
  );
}

function Devices({ data }: { data: VisitorDevices }) {
  if (data.totalSessions === 0) return <Note>{NO_RECORD}</Note>;
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: 20 }}>
        <ShareList title="기기" rows={data.devices} other={data.otherDevices} />
        <ShareList title="브라우저" rows={data.browsers} other={data.otherBrowsers} />
      </div>
      <Note>비중은 전체 {num(data.totalSessions)}세션 기준입니다.</Note>
    </>
  );
}

export function DevicesCard({ data, onRetry }: { data: VisitorsData; onRetry: () => void }) {
  return (
    <SectionCard title="기기·브라우저" desc="어떤 환경에서 방문했나">
      <Ga4BlockView block={data.devices} onRetry={onRetry} render={(devices) => <Devices data={devices} />} />
      <Ga4Meta block={data.devices} range={data.scope.current} />
    </SectionCard>
  );
}
