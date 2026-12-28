// app/(dashboard)/seo-audit/components/CheckRow.tsx
// 기술 체크 1개 — 판정·근거·권고는 펼쳐 보이고, 관측 원본값과 영향 URL 만 접는다.
// 저장된 문자열은 React 텍스트로만 출력하고 URL 은 http(s)일 때만 링크로 만든다.
'use client';

import type { CheckStatus, SeoCheckResult } from '@/types/seo';
import { CHECK_STATUS_META } from '../constants';
import { ObservationList, ProvenanceChips, ProvenanceSummary } from './CheckProvenance';
import { Fold } from './Fold';

const MAX_URLS = 20;

function StatusBadge({ status }: { status: CheckStatus }) {
  const meta = CHECK_STATUS_META[status];
  return (
    <span style={{ fontSize: 12, fontWeight: 700, color: meta.color, background: meta.bg, borderRadius: 4, padding: '2px 7px', flexShrink: 0 }}>
      {meta.label}
    </span>
  );
}

export function AffectedUrls({ urls }: { urls: string[] }) {
  return (
    <ul style={{ margin: 0, paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 2 }}>
      {urls.map((u, i) => (
        <li key={i} style={{ fontSize: 12, color: 'var(--sub)', wordBreak: 'break-all' }}>
          {/^https?:\/\//i.test(u)
            ? <a href={u} target="_blank" rel="noopener noreferrer nofollow" style={{ color: 'var(--blue-400)' }}>{u}</a>
            : u}
        </li>
      ))}
    </ul>
  );
}

export function CheckRow({ c }: { c: SeoCheckResult }) {
  const observations = c.observations ?? [];
  const subFindings = c.subFindings ?? [];
  const urls = c.affectedUrls.slice(0, MAX_URLS);

  return (
    <li style={{ listStyle: 'none', padding: '12px 16px', borderTop: '1px solid var(--border2)', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px 10px', flexWrap: 'wrap' }}>
        <StatusBadge status={c.status} />
        <h4 style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text)' }}>{c.label}</h4>
        <ProvenanceChips c={c} />
        {c.evaluatedSamples > 0 && (
          <span style={{ fontSize: 12, color: 'var(--sub)' }}>
            확인한 페이지 {c.evaluatedSamples}{c.failedSamples > 0 && ` (문제 ${c.failedSamples})`}
          </span>
        )}
      </div>

      {c.detail && <p style={{ fontSize: 12, color: 'var(--text)', lineHeight: 1.6 }}>{c.detail}</p>}
      <ProvenanceSummary c={c} />

      {subFindings.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {subFindings.map((f, i) => (
            <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color: 'var(--text)' }}>
              <StatusBadge status={f.status} /> {f.label}
            </span>
          ))}
        </div>
      )}

      {c.recommendation && (
        <p style={{ fontSize: 12, color: 'var(--text)', background: 'var(--n100)', borderRadius: 6, padding: '8px 10px', lineHeight: 1.6 }}>
          <strong>권고</strong> {c.recommendation}
        </p>
      )}

      {observations.length > 0 && <Fold label={`관측 원본값 ${observations.length}건`}><ObservationList observations={observations} /></Fold>}
      {urls.length > 0 && <Fold label={`영향 URL ${urls.length}개`}><AffectedUrls urls={urls} /></Fold>}
    </li>
  );
}
