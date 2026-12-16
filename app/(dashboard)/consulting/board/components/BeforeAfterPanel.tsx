// app/(dashboard)/consulting/board/components/BeforeAfterPanel.tsx
// 최근 실행의 전후 관측과 실행 기록(minteq 설계 §4.5). 실행 완료와 측정 완료는 별개로 보인다.
// 서버는 상태·사유 코드만 준다 — 여기서도 효과를 단정하는 문구를 만들지 않는다.
'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { BeforeAfter, BoardItemKey, Observation } from '@/types/board';
import { coveragePercent } from '@/lib/seo/score-view';
import { useItemActions } from '../hooks/use-board';
import {
  ACTION_LABELS,
  COMPARISON_META,
  COMPARISON_REASON_LABELS,
  EXECUTION_STATUS_META,
  formatDateTime,
  formatValue,
  observationStatusText,
  resultLink,
} from '../constants';

const badge = (m: { label: string; color: string; bg: string }) => (
  <span style={{ fontSize: 11.5, fontWeight: 700, color: m.color, background: m.bg, borderRadius: 4, padding: '1px 6px' }}>{m.label}</span>
);

function ObsList({ title, rows }: { title: string; rows: Observation[] }) {
  return (
    <div style={{ flex: 1, minWidth: 200 }}>
      <p style={{ fontSize: 12, color: 'var(--sub)', margin: '0 0 4px' }}>{title}</p>
      {rows.length === 0 ? (
        <p style={{ fontSize: 12, color: 'var(--sub)', margin: 0 }}>관측 없음</p>
      ) : (
        <ul style={{ margin: 0, paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 2 }}>
          {rows.map((o, i) => (
            <li key={`${o.refId}-${i}`} style={{ fontSize: 12, color: 'var(--text)' }}>
              {formatValue(o.value)}
              {o.status && <span style={{ color: 'var(--sub)' }}> · {observationStatusText(o.status)}</span>}
              {coveragePercent(o.coverage) !== null && <span style={{ color: 'var(--sub)' }}> · 판정률 {coveragePercent(o.coverage)}%</span>}
              {o.version && <span style={{ color: 'var(--sub)' }}> · 기준 {o.version}</span>}
              <span style={{ color: 'var(--sub)' }}> · {formatDateTime(o.observedAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Comparison({ c }: { c: BeforeAfter }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, fontSize: 12 }}>
        {badge(EXECUTION_STATUS_META[c.executionStatus])}
        {badge(COMPARISON_META[c.measurement])}
        <span style={{ color: 'var(--sub)' }}>실행 {formatDateTime(c.executedAt)}</span>
      </span>
      {c.reasons.length > 0 && (
        <p style={{ fontSize: 12, color: 'var(--sub)', margin: 0 }}>{c.reasons.map((r) => COMPARISON_REASON_LABELS[r]).join(' · ')}</p>
      )}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <ObsList title="실행 전" rows={c.before} />
        <ObsList title="실행 후" rows={c.after} />
      </div>
    </div>
  );
}

function ActionHistory({ itemKey, domainId }: { itemKey: BoardItemKey; domainId: string | null }) {
  const q = useItemActions(itemKey, true);
  const rows = q.data?.pages.flatMap((p) => p.items) ?? [];
  if (q.isPending) return <p style={{ fontSize: 12, color: 'var(--sub)', margin: 0 }}>실행 기록을 불러오는 중…</p>;
  if (q.isError) return <p role="alert" style={{ fontSize: 12, color: '#dc2626', margin: 0 }}>실행 기록을 불러오지 못했습니다: {q.error.message}</p>;
  if (rows.length === 0) return <p style={{ fontSize: 12, color: 'var(--sub)', margin: 0 }}>실행 기록이 없습니다.</p>;
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {rows.map((r) => {
        const link = resultLink(r.resultRef, domainId);
        return (
          <li key={r.id} style={{ padding: '6px 0', borderTop: '1px solid var(--border2)', display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', fontSize: 12 }}>
            {badge(EXECUTION_STATUS_META[r.status])}
            <span style={{ color: 'var(--text)' }}>{ACTION_LABELS[r.actionType]}</span>
            <span style={{ color: 'var(--sub)' }}>승인 {formatDateTime(r.approvedAt)}</span>
            {r.failCode && <span style={{ color: '#dc2626' }}>{r.failCode}</span>}
            {badge(COMPARISON_META[r.comparison.measurement])}
            {link && <Link href={link.href} style={{ color: 'var(--blue-400)' }}>{link.label}</Link>}
          </li>
        );
      })}
      {q.hasNextPage && (
        <li style={{ paddingTop: 6 }}>
          <button type="button" className="btn btn-ghost" disabled={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>
            {q.isFetchingNextPage ? '불러오는 중…' : '기록 더 보기'}
          </button>
        </li>
      )}
    </ul>
  );
}

export function BeforeAfterPanel({ itemKey, latest, domainId }: { itemKey: BoardItemKey; latest: BeforeAfter | null; domainId: string | null }) {
  const [showHistory, setShowHistory] = useState(false);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <p style={{ fontSize: 12, color: 'var(--sub)', margin: 0 }}>최근 실행 전후</p>
        <button type="button" className="btn btn-ghost" style={{ marginLeft: 'auto', padding: '2px 8px', fontSize: 12 }} onClick={() => setShowHistory((v) => !v)} aria-expanded={showHistory}>
          {showHistory ? '실행 기록 닫기' : '실행 기록'}
        </button>
      </div>
      {latest ? <Comparison c={latest} /> : <p style={{ fontSize: 12, color: 'var(--sub)', margin: 0 }}>아직 실행하지 않았습니다.</p>}
      {latest && <p style={{ fontSize: 11, color: 'var(--sub)', margin: 0 }}>전후 관측은 같은 조건일 때만 비교합니다. 개선 효과를 보장하지 않습니다.</p>}
      {showHistory && <ActionHistory itemKey={itemKey} domainId={domainId} />}
    </div>
  );
}
