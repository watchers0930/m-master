// app/(dashboard)/seo-audit/components/AuditHistory.tsx
// 진단 이력 — 같은 기준(market·scope·scoreVersion)으로 과거 실행을 비교(설계 §8).
// 행 선택 시 '기술 문제'의 상세만 그 진단으로 바뀐다(요약은 그대로). selectedId = 직접 고른 진단.
// 점수 표시는 scoreView 단일 출처(확인 비율 90% 미만 숫자 비노출). 최신 진단과 점수 기준(v1↔v2)이 다르면 '비교 불가'(minteq 설계 §2.2).
'use client';

import type { SeoAuditDTO } from '@/types/seo';
import { AUDIT_STATUS_META, COVERAGE_LABEL, SCOPE_LABELS, auditScoreView, coverageText, formatDateTime, insufficientText, toScoreVersion } from '../constants';

const hasTechnical = (a: SeoAuditDTO) => a.technicalScore !== null || a.coverage !== null;

function scoreText(a: SeoAuditDTO): string {
  const v = auditScoreView(a);
  if (v.kind === 'score') return `${v.score}점 · ${COVERAGE_LABEL} ${coverageText(v.coverage)}`;
  return hasTechnical(a) ? insufficientText(v.coverage) : '점수 없음';
}

interface Props {
  audits: SeoAuditDTO[];
  loading: boolean;
  error: string | null;
  hasMore: boolean;
  fetchingMore: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onLoadMore: () => void;
  onRetry: () => void;
}

export function AuditHistory({ audits, loading, error, hasMore, fetchingMore, selectedId, onSelect, onLoadMore, onRetry }: Props) {
  // 이력은 최신순 — 기술 점수가 있는 가장 최근 진단의 점수 기준을 비교 기준으로 삼는다(키워드·순위 전용 진단은 제외).
  const latestVersion = toScoreVersion(audits.find(hasTechnical)?.scoreVersion);
  return (
    <div className="card">
      <div className="card-head">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--c400)" strokeWidth="1.8" strokeLinecap="round">
          <path d="M3 3v5h5" /><path d="M3.05 13A9 9 0 106 5.3L3 8" /><path d="M12 7v5l4 2" />
        </svg>
        <span className="card-title">진단 이력</span>
        <span style={{ fontSize: 12, color: 'var(--sub)' }}>{audits.length}{hasMore ? '+' : ''}건 · 시각은 한국 시간</span>
      </div>

      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '36px 0' }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--blue-400)" strokeWidth="2" strokeLinecap="round" style={{ animation: 'spin 1s linear infinite' }}>
            <path d="M21 12a9 9 0 11-6.219-8.56" />
          </svg>
        </div>
      ) : error ? (
        <div style={{ textAlign: 'center', padding: '32px 0' }}>
          <p role="alert" style={{ color: '#dc2626', fontSize: 12.5 }}>{error}</p>
          <button type="button" className="btn btn-ghost" style={{ marginTop: 10 }} onClick={onRetry}>다시 시도</button>
        </div>
      ) : audits.length === 0 ? (
        <p style={{ textAlign: 'center', fontSize: 12, color: 'var(--sub)', padding: '36px 20px' }}>
          아직 실행한 진단이 없습니다.
        </p>
      ) : (
        <>
          {audits.map((a) => {
            const meta = AUDIT_STATUS_META[a.status];
            const isActive = a.id === selectedId;
            const versionChanged = hasTechnical(a) && toScoreVersion(a.scoreVersion) !== latestVersion;
            return (
              <button
                key={a.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => onSelect(a.id)}
                style={{
                  width: '100%', textAlign: 'left', background: isActive ? 'var(--n100)' : 'none', border: 'none',
                  borderBottom: '1px solid var(--border2)', padding: '10px 16px', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
                }}
              >
                <span style={{ fontSize: 12, fontWeight: 700, color: meta.color, background: meta.bg, borderRadius: 5, padding: '2px 7px', flexShrink: 0 }}>{meta.label}</span>
                <span style={{ fontSize: 11.5, color: 'var(--text)', fontWeight: 600, flexShrink: 0 }}>{SCOPE_LABELS[a.scope]}</span>
                <span style={{ fontSize: 12, color: 'var(--sub)' }}>{formatDateTime(a.createdAt)}</span>
                {isActive && <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--blue-400)', flexShrink: 0 }}>선택됨</span>}
                {versionChanged && (
                  <span title="점수 기준이 달라 최신 진단과 점수를 비교할 수 없습니다" style={{ fontSize: 11, color: 'var(--sub)', background: 'var(--n100)', borderRadius: 4, padding: '1px 6px', flexShrink: 0 }}>
                    기준 {toScoreVersion(a.scoreVersion)} · 비교 불가
                  </span>
                )}
                <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--sub)', flexShrink: 0 }}>{scoreText(a)}</span>
              </button>
            );
          })}
          {hasMore && (
            <div style={{ padding: '10px 16px', textAlign: 'center' }}>
              <button type="button" className="btn btn-ghost" disabled={fetchingMore} onClick={onLoadMore}>
                {fetchingMore ? '불러오는 중…' : '이력 더 보기'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
