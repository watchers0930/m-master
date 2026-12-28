// app/(dashboard)/seo-audit/components/TechnicalScoreCard.tsx
// 점검 범위·기술 점수·확인 비율 요약. minteq 설계 §4.3: 표시 판정은 scoreView() 단일 출처 —
// 판정률 90% 미만·없음이면 점수 숫자를 보이지 않고 '판정 부족'만 보인다.
// 홈 1페이지 진단을 '전체 도메인 완료'로 표현하지 않는다.
'use client';

import type { SeoAuditDTO } from '@/types/seo';
import { COVERAGE_LABEL, MODE_LABELS, auditScoreView, coverageText, insufficientText } from '../constants';
import { crawlScopeText } from '../seo-text';

function scoreColor(score: number): string {
  if (score >= 80) return 'var(--green-700)';
  if (score >= 50) return 'var(--amber-700)';
  return '#dc2626';
}

export function TechnicalScoreCard({ audit }: { audit: SeoAuditDTO }) {
  const view = auditScoreView(audit);

  return (
    <div className="card">
      <div className="card-head">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--c400)" strokeWidth="1.8" strokeLinecap="round">
          <path d="M22 11.08V12a10 10 0 11-5.93-9.14" /><path d="M22 4L12 14.01l-3-3" />
        </svg>
        <span className="card-title">기술 점수 · {crawlScopeText(audit.crawledPages)}</span>
        <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--sub)' }}>
          기준 {view.version}{view.version === 'v1' ? ' (직접 접속 확인 도입 전 — v2와 비교 불가)' : ''}
        </span>
      </div>

      <div style={{ padding: '16px', display: 'flex', gap: 20, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ textAlign: 'center', minWidth: 96 }}>
          {view.kind === 'insufficient' ? (
            <>
              <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--sub)' }}>—</div>
              <div style={{ fontSize: 12, color: 'var(--sub)', marginTop: 2 }}>{insufficientText(view.coverage)}</div>
            </>
          ) : (
            <>
              <div style={{ fontSize: 40, fontWeight: 800, lineHeight: 1, color: scoreColor(view.score), fontFamily: "'SCoreDream', 'Paperlogy', sans-serif" }}>
                {view.score}
              </div>
              <div style={{ fontSize: 12, color: 'var(--sub)', marginTop: 4 }}>/ 100점</div>
            </>
          )}
        </div>

        <div style={{ flex: 1, minWidth: 180, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }}>
            <span style={{ color: 'var(--sub)' }}>{COVERAGE_LABEL}</span>
            <span style={{ color: 'var(--text)', fontWeight: 700 }}>{coverageText(audit.coverage)}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }}>
            <span style={{ color: 'var(--sub)' }}>확인한 페이지</span>
            <span style={{ color: 'var(--text)', fontWeight: 700 }}>
              {audit.crawledPages ?? '—'}
              {audit.requestedPages ? ` / 요청 ${audit.requestedPages}` : ''}
            </span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }}>
            <span style={{ color: 'var(--sub)' }}>수집 모드</span>
            <span style={{ color: 'var(--text)', fontWeight: 700 }}>{audit.mode ? MODE_LABELS[audit.mode] : '—'}</span>
          </div>

          {view.kind === 'insufficient' && audit.technicalScore !== null && (
            <div style={{ marginTop: 2, display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--amber-700)', background: 'var(--amber-100)', borderRadius: 5, padding: '4px 8px', alignSelf: 'flex-start' }}>
              확인할 수 있었던 항목이 90%에 못 미쳐 점수를 표시하지 않습니다. &apos;미확인&apos; 항목의 사유를 확인하세요.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
