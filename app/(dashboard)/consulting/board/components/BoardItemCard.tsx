// app/(dashboard)/consulting/board/components/BoardItemCard.tsx
// 보드 항목 1개: 근거 → 현재/제안 설정 → 실행(가능·불가 사유·수동 안내·재확인) → 최근 실행 전후.
// 실행 가능 여부·사유는 서버 값만 따른다. 확장소재 등록은 내용 입력이 필요해 기존 광고 화면에서 작성·등록한다.
'use client';

import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { useConversionTracking } from '@/hooks/useConversionTracking';
import type { ActionAvailability, ActionType, BoardItem } from '@/types/board';
import { ACTION_LABELS, KIND_LABELS, SEVERITY_META } from '../constants';
import { invalidateBoard } from '../hooks/use-board';
import { EvidencePanel } from './EvidencePanel';
import { SettingDiff } from './SettingDiff';
import { BeforeAfterPanel } from './BeforeAfterPanel';

interface Props {
  item: BoardItem;
  domainId: string | null;
  onApprove: (item: BoardItem, actionType: ActionType) => void;
  onRefresh: () => void;
}

/** conversion_tracking:{adAccountId} 에서 계정 ID — 형식이 다르면 null(재확인 버튼 숨김) */
function trackingAccountId(item: BoardItem): string | null {
  if (item.kind !== 'conversion_tracking') return null;
  const id = item.key.slice('conversion_tracking:'.length);
  return item.key.startsWith('conversion_tracking:') && id && !id.includes(':') ? id : null;
}

function TrackingRecheck({ accountId, label }: { accountId: string; label: string }) {
  const qc = useQueryClient();
  const { check } = useConversionTracking(accountId);
  return (
    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
      <button type="button" className="btn btn-ghost" disabled={check.isPending}
        onClick={() => check.mutate(undefined, { onSettled: () => invalidateBoard(qc) })}>
        {check.isPending ? '확인 중…' : label}
      </button>
      {check.isError && <span role="alert" style={{ fontSize: 12, color: '#dc2626' }}>{check.error.message}</span>}
    </span>
  );
}

function ActionRow({ a, item, onApprove, onRefresh }: { a: ActionAvailability; item: BoardItem; onApprove: Props['onApprove']; onRefresh: () => void }) {
  const accountId = trackingAccountId(item);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '8px 0', borderTop: '1px solid var(--border2)' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <strong style={{ fontSize: 12.5 }}>{a.type === 'manual' ? '직접 조치' : ACTION_LABELS[a.type]}</strong>
        {a.type === 'ads_extensions' ? (
          <Link href="/ads" className="btn btn-ghost" style={{ fontSize: 12 }}>광고 그룹 화면에서 작성·등록</Link>
        ) : a.type !== 'manual' && (
          <button type="button" className="btn btn-teal" disabled={!a.available} onClick={() => a.type !== 'manual' && onApprove(item, a.type)}>
            미리보기·승인
          </button>
        )}
        {a.recheck && a.recheck.endpoint === 'GET /api/consulting/board' && (
          <button type="button" className="btn btn-ghost" onClick={onRefresh}>{a.recheck.label}</button>
        )}
        {a.recheck && a.recheck.endpoint !== 'GET /api/consulting/board' && accountId && (
          <TrackingRecheck accountId={accountId} label={a.recheck.label} />
        )}
      </div>
      {!a.available && a.blockedReason && <p style={{ fontSize: 12, color: 'var(--amber-700)', margin: 0 }}>{a.blockedReason}</p>}
      {a.manualSteps && a.manualSteps.length > 0 && (
        <ol style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 2 }}>
          {a.manualSteps.slice(0, 6).map((s, i) => <li key={i} style={{ fontSize: 12, color: 'var(--text)' }}>{s}</li>)}
        </ol>
      )}
    </div>
  );
}

export function BoardItemCard({ item, domainId, onApprove, onRefresh }: Props) {
  const sev = SEVERITY_META[item.severity];
  return (
    <div className="card">
      <div className="card-head" style={{ gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: sev.color, background: sev.bg, borderRadius: 4, padding: '2px 7px' }}>{sev.label}</span>
        <span className="card-title">{item.title}</span>
        <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--sub)' }}>{KIND_LABELS[item.kind]}</span>
      </div>
      <div style={{ padding: '12px 16px', display: 'grid', gap: 12 }}>
        <EvidencePanel evidence={item.evidence} />
        <SettingDiff rows={item.settings} />
        {item.actions.length > 0 && (
          <div>
            <p style={{ fontSize: 12, color: 'var(--sub)', margin: '0 0 2px' }}>실행</p>
            {item.actions.map((a, i) => <ActionRow key={`${a.type}-${i}`} a={a} item={item} onApprove={onApprove} onRefresh={onRefresh} />)}
          </div>
        )}
        <BeforeAfterPanel itemKey={item.key} latest={item.latest} domainId={domainId} />
      </div>
    </div>
  );
}
