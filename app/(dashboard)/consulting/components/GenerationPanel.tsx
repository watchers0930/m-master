// app/(dashboard)/consulting/components/GenerationPanel.tsx
// 전략 리포트 생성 패널: 월 마케팅 예산(선택) 입력 + 비용 발생 명시 + 생성 실행.
// 표시와 이벤트 연결만 한다. 입력 상태·요청·오류 분기는 hooks/use-report-generation.ts 가 맡는다.
// 통화는 market 기본 통화로 고정(서버가 최종 검증) — 프론트는 임의 환산/계산을 하지 않는다(§4.2).
'use client';

import Link from 'next/link';
import { formatKrw } from '@/lib/utils/krw';
import type { Market, ConsultingReportDTO, WeeklyReviewDTO } from '../types';
import { CURRENCY_SYMBOL } from '../constants';
import { useReportGeneration } from '../hooks/use-report-generation';
import { FreshnessList } from './weekly/FreshnessList';

interface Props {
  domainId: string;
  market: Market;
  canWrite: boolean;
  /** 주간 카드와 같은 조회 결과(신선도·예약 기준액). 없으면 조회 중이거나 실패 */
  review: WeeklyReviewDTO | null;
  reviewLoading: boolean;
  /** 마지막 조회가 실패함. review 가 남아 있어도 이전 조회 결과다 */
  reviewFailed: boolean;
  onReport: (report: ConsultingReportDTO) => void;
  /** 이미 생성 중이거나 비용 미확정인 기존 리포트로 전환(요청 당시 domainId 포함) */
  onPendingReport: (reportId: string, domainId: string) => void;
}

const GATE_TITLE = 'Starter 플랜부터 사용할 수 있습니다';

/** 수집 CTA — 현재 도메인 문맥을 딥링크로 넘겨 목적 화면이 같은 도메인을 선택하게 한다(§7·지적 2). */
function DataRequiredGuide({ domainId }: { domainId: string }) {
  const q = `?domainId=${encodeURIComponent(domainId)}`;
  return (
    <div role="status" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '12px 14px', borderRadius: 8, background: 'var(--n100)' }}>
      <p style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)' }}>종합할 진단 데이터가 아직 없습니다</p>
      <p style={{ fontSize: 11, color: 'var(--sub)', lineHeight: 1.6 }}>
        SEO·AI 가시성·GA4 중 사용 가능한 데이터가 없습니다. 데이터 연결 후 다시 시도하세요. 아래에서 SEO 또는 AI 가시성 진단을 수집하거나, 설정에서 GA4 연결 상태를 확인해 주세요.
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Link href={`/seo-audit${q}`} className="btn btn-ghost" style={{ padding: '5px 12px' }}>SEO 진단 수집</Link>
        <Link href={`/visibility${q}`} className="btn btn-ghost" style={{ padding: '5px 12px' }}>AI 가시성 수집</Link>
        <Link href="/settings" className="btn btn-ghost" style={{ padding: '5px 12px' }}>GA4 연결 확인</Link>
      </div>
    </div>
  );
}

export function GenerationPanel({ domainId, market, canWrite, review, reviewLoading, reviewFailed, onReport, onPendingReport }: Props) {
  const { amountText, setAmountText, currency, busy, error: err, generate } =
    useReportGeneration({ domainId, market, canWrite, onReport, onPendingReport });
  // 재조회가 실패해도 react-query 는 이전 값을 남긴다. 예약 기준액은 현재 값이라고 확인된 것만 금액으로 보여준다.
  const reserveText = reviewFailed ? '확인하지 못함'
    : review ? formatKrw(review.reserveKrw)
    : reviewLoading ? '확인 중' : '확인하지 못함';

  return (
    <div className="card">
      <div className="card-head">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--c400)" strokeWidth="1.8" strokeLinecap="round">
          <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
        </svg>
        <span className="card-title">새 전략 리포트 생성</span>
      </div>

      <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <p style={{ fontSize: 12, color: 'var(--sub)', lineHeight: 1.6 }}>
          저장된 <strong style={{ color: 'var(--text)' }}>SEO·GEO 진단</strong>과 연결된 <strong style={{ color: 'var(--text)' }}>GA4 성과</strong>(생성 시 1회 조회)를 종합해
          채널 믹스·예산 배분·우선순위 액션을 한 번에 제안합니다. 광고를 집행하지 않으며, 전략 생성에만 AI를 1회 호출합니다.
        </p>

        {/* 월 마케팅 예산 (선택) — 금액 배분은 서버가 계산(§4.2) */}
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 12, color: 'var(--sub)', fontWeight: 600 }}>월 마케팅 예산 (선택)</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, height: 34, padding: '0 10px', borderRadius: 7, border: '1px solid var(--border)', background: 'var(--n100)', fontSize: 12, fontWeight: 700, color: 'var(--text)', flexShrink: 0 }}>
              {CURRENCY_SYMBOL[currency]} {currency}
            </span>
            <input
              type="text"
              inputMode="numeric"
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              disabled={busy}
              placeholder="예: 3000000 (비우면 비율만 제안)"
              style={{ flex: 1, minWidth: 0, height: 34, borderRadius: 7, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', fontSize: 12, padding: '0 10px', fontFamily: 'inherit' }}
            />
          </span>
          <span style={{ fontSize: 12, color: 'var(--sub)' }}>
            통화는 도메인 시장({market}) 기준으로 고정됩니다. 입력 시 채널별 배분 금액을, 비우면 비율만 제안합니다.
          </span>
        </label>

        {/* 비용 경고 (설계 §6.1: 생성만 유료 — 조회는 무과금) */}
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '8px 12px', borderRadius: 7, background: 'var(--amber-100)' }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--amber-700)" strokeWidth="1.8" strokeLinecap="round" style={{ flexShrink: 0, marginTop: 1 }}>
            <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
            <line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
          <ul style={{ margin: 0, padding: 0, listStyle: 'none', fontSize: 12, lineHeight: 1.6, color: 'var(--amber-700)' }}>
            <li>
              생성 시 예약 기준액 {reserveText} · 확정 청구액이 아닙니다
            </li>
            <li>비용은 월 비용 한도에서 차감됩니다. 조회는 과금되지 않습니다</li>
            <li>같은 입력의 결과를 재사용하면 비용이 들지 않습니다</li>
          </ul>
        </div>

        {/* 에러: data_required 는 수집 CTA, 그 외는 서버 메시지 (설계 §6.6) */}
        {err && err.code === 'data_required' && <DataRequiredGuide domainId={domainId} />}
        {err && err.code !== 'data_required' && (
          <p role="alert" style={{ fontSize: 11.5, color: '#dc2626' }}>{err.message}</p>
        )}

        {/* 경고가 있어도 생성을 막지 않는다 — 데이터·권한 판정은 서버가 한다 */}
        <div>
          <FreshnessList items={review?.freshness ?? null} loading={reviewLoading} outdated={reviewFailed} />
          <p style={{ fontSize: 12, color: 'var(--sub)', marginTop: 4 }}>GA4는 생성할 때 새로 조회합니다. 위 시각은 이 화면의 조회 시각입니다</p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-primary"
            style={{ opacity: canWrite ? 1 : 0.5 }}
            disabled={!canWrite || busy}
            title={canWrite ? undefined : GATE_TITLE}
            onClick={() => { void generate(); }}
          >
            {busy ? '생성 중…' : '전략 리포트 생성'}
          </button>
        </div>
      </div>
    </div>
  );
}
