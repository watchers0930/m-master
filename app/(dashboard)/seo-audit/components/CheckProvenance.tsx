// app/(dashboard)/seo-audit/components/CheckProvenance.tsx
// 체크 1개의 판정 출처·충돌·미확인 사유·표본·관측 근거 표시(minteq 설계 §2.2 SeoCheckResult 선택 필드).
// 과거(v1) 행은 이 필드들이 없으므로 아무것도 그리지 않는다. 관측 문자열은 텍스트로만 렌더(설계 §6 XSS),
// URL 은 http(s)일 때만 링크로 만든다.
'use client';

import type { CheckObservation, SeoCheckResult } from '@/types/seo';
import { CHECK_SOURCE_LABELS, CHECK_STATUS_META, DIRECT_REASON_LABELS, formatDateTime } from '../constants';

const chip = { fontSize: 11, borderRadius: 4, padding: '1px 6px', flexShrink: 0 } as const;

/** 행 머리에 붙는 짧은 표식: 출처·충돌 */
export function ProvenanceChips({ c }: { c: SeoCheckResult }) {
  if (!c.source && !c.conflict) return null;
  return (
    <>
      {c.source && (
        <span style={{ ...chip, color: 'var(--sub)', background: 'var(--n100)' }}>{CHECK_SOURCE_LABELS[c.source]}</span>
      )}
      {c.conflict && (
        <span title="직접 확인과 공급자의 판정이 서로 다릅니다" style={{ ...chip, color: 'var(--amber-700)', background: 'var(--amber-100)', fontWeight: 700 }}>
          출처 간 판정 다름
        </span>
      )}
    </>
  );
}

/** 행 아래 한 줄 요약: 미확인 사유·표본·주의 문구 */
export function ProvenanceSummary({ c }: { c: SeoCheckResult }) {
  const finalObs = c.observations?.find((o) => o.source === c.source) ?? null;
  const reason = c.status === 'unknown' || c.status === 'fail' ? finalObs?.reason ?? null : null;
  const parts: string[] = [];
  if (reason) parts.push(`사유: ${DIRECT_REASON_LABELS[reason]}`);
  if (c.sample) {
    parts.push(`확인 ${c.sample.checked} · 실패 ${c.sample.failed} · 미확인 ${c.sample.unknown} (상한 ${c.sample.limit})`);
  } else if (c.unknownSamples && c.unknownSamples > 0) {
    parts.push(`미확인 표본 ${c.unknownSamples}`);
  }
  if (parts.length === 0 && !c.note) return null;
  return (
    <div style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 2 }}>
      {parts.length > 0 && <p style={{ fontSize: 11, color: 'var(--sub)', margin: 0 }}>{parts.join(' · ')}</p>}
      {c.note && <p style={{ fontSize: 11, color: 'var(--sub)', margin: 0 }}>※ {c.note}</p>}
    </div>
  );
}

function ObservationRow({ o }: { o: CheckObservation }) {
  const meta = CHECK_STATUS_META[o.status];
  const safeUrl = o.url && /^https?:\/\//i.test(o.url) ? o.url : null;
  const details = Object.entries(o.detail ?? {}).slice(0, 12);
  return (
    <li style={{ fontSize: 12, color: 'var(--text)', display: 'flex', flexDirection: 'column', gap: 2 }}>
      <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        <strong>{CHECK_SOURCE_LABELS[o.source]}</strong>
        <span style={{ color: meta.color }}>{meta.label}</span>
        {o.httpStatus !== null && <span style={{ color: 'var(--sub)' }}>HTTP {o.httpStatus}</span>}
        {o.reason && <span style={{ color: 'var(--sub)' }}>{DIRECT_REASON_LABELS[o.reason]}</span>}
        <span style={{ color: 'var(--sub)' }}>{formatDateTime(o.observedAt)}</span>
      </span>
      {o.url && (
        <span style={{ color: 'var(--sub)', wordBreak: 'break-all' }}>
          {safeUrl ? <a href={safeUrl} target="_blank" rel="noopener noreferrer nofollow" style={{ color: 'var(--blue-400)' }}>{o.url}</a> : o.url}
        </span>
      )}
      {details.length > 0 && (
        <span style={{ color: 'var(--sub)', wordBreak: 'break-all' }}>
          {details.map(([k, v]) => `${k}=${v === null ? '—' : String(v)}`).join(' · ')}
        </span>
      )}
    </li>
  );
}

/** 펼친 상세의 관측 근거 목록(직접·공급자 각각) */
export function ObservationList({ observations }: { observations: CheckObservation[] }) {
  if (observations.length === 0) return null;
  return (
    <div>
      <p style={{ fontSize: 12, color: 'var(--sub)', marginBottom: 4 }}>관측 근거</p>
      <ul style={{ margin: 0, paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {observations.map((o, i) => <ObservationRow key={`${o.source}-${i}`} o={o} />)}
      </ul>
    </div>
  );
}
