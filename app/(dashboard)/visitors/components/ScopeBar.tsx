'use client';

// 조회 범위 선택 — 도메인·기간·내부 화면 제외, 그리고 이 설정이 적용되지 않는 실시간 배지.
import { Ga4DomainSelect } from '@/components/ga4/Ga4DomainSelect';
import type { VisitorsScope } from '@/hooks/useVisitorsScope';
import { PeriodPicker } from '../PeriodPicker';
import { RealtimeBadge } from '../RealtimeBadge';

function ExcludeSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)}
      className="btn btn-ghost" style={{ whiteSpace: 'normal', textAlign: 'left', color: 'var(--text)' }}
    >
      <span aria-hidden="true" style={{ flexShrink: 0, width: 28, height: 16, padding: 2, borderRadius: 8, background: on ? 'var(--blue-400)' : 'var(--n400)' }}>
        <span style={{ display: 'block', width: 12, height: 12, borderRadius: '50%', background: '#fff', transform: on ? 'translateX(12px)' : 'none', transition: 'transform 0.14s' }} />
      </span>
      <span>내부·테스트 화면 제외(일부 외부 이용 포함 가능)</span>
      <span aria-hidden="true" style={{ flexShrink: 0, color: 'var(--sub)' }}>{on ? '켬' : '끔'}</span>
    </button>
  );
}

export function ScopeBar({ scope }: { scope: VisitorsScope }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <Ga4DomainSelect value={scope.domainId} onChange={scope.setDomainId} />
      <PeriodPicker value={scope.period} onChange={scope.setPeriod} />
      <ExcludeSwitch on={scope.excludeInternal} onChange={scope.setExcludeInternal} />
      <RealtimeBadge domainId={scope.domainId} />
    </div>
  );
}
