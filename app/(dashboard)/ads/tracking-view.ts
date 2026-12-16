// app/(dashboard)/ads/tracking-view.ts
// 전환 추적 '설치'와 '검증'을 구분하는 화면 문구(minteq 설계 §2.2 전환 추적 — 표시 라벨 정본).
// 신뢰 판정은 lib/ads/tracking/check.ts isTrackingTrusted 단일 출처 — 여기서는 문구만 고른다(판정 재구현 금지).
// TrackingCard(계정 화면)와 LaunchAllButton(실행 경고)이 같은 문구를 쓰게 하려고 한 곳에 둔다.

import { TRACKING_LABEL, isTrackingTrusted, type TrackingCheck } from '@/lib/ads/tracking/check';
import type { TrackingVerification } from '@/types/ads';

const fmtDateTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString('ko-KR') : null);

/** 상태 라벨: 검증됨 / 사이트에 설치됨 (네이버 집계 미확인) / 확인 오래됨 / 그 밖의 설치 확인 상태 */
export function trackingStatusLabel(check: TrackingCheck | null, verification: TrackingVerification, hasKey: boolean): { text: string; trusted: boolean } {
  if (!check) return { text: hasKey ? '아직 확인 안 함' : TRACKING_LABEL.not_configured, trusted: false };
  const trusted = isTrackingTrusted(check, verification);
  if (trusted) return { text: '검증됨', trusted };
  if (check.status !== 'installed') return { text: TRACKING_LABEL[check.status], trusted };
  // installed 인데 신뢰 불가: 집계로 검증됐다면 남은 원인은 확인 시각이 오래된 것뿐이다.
  if (verification.state === 'verified') return { text: '설치됨(확인이 오래됨 — 다시 확인하세요)', trusted };
  return { text: '사이트에 설치됨 (네이버 집계 미확인)', trusted };
}

/** 검증 상태 보조 문구 — 집계 범위(MINTEQ가 만든 캠페인 합계, lib/ops/report/checks/ads.ts와 같은 표현)와 특정 페이지·이벤트 검증이 아님을 함께 밝힌다. */
export function verificationDetail(v: TrackingVerification): string {
  const synced = fmtDateTime(v.statsSyncedAt);
  const syncPart = synced ? `성과 동기화 ${synced}` : '성과 동기화 기록 없음';
  if (v.state === 'verified') {
    return `최근 ${v.windowDays}일 네이버 집계 전환 확인(마지막 전환일 ${v.lastConversionDate ?? '—'}) · ${syncPart} · MINTEQ가 만든 캠페인 합계이며 특정 페이지·이벤트 검증은 아닙니다`;
  }
  if (v.state === 'unverified') {
    return `최근 ${v.windowDays}일 MINTEQ가 만든 캠페인 합계 전환 0건 — 미검증(설치 실패 아님) · ${syncPart}`;
  }
  if (!v.basisAt) return '집계 기준 시각이 없습니다 — 공통키를 저장하거나 설치를 확인한 뒤부터 네이버 집계로 검증합니다';
  return `검증 기준 ${fmtDateTime(v.basisAt)} 이후 확인할 집계가 없습니다 · ${syncPart}`;
}

/** 실행 경고용 짧은 사유 */
export function untrustedReason(check: TrackingCheck | null, verification: TrackingVerification): string {
  if (!check) return '확인 기록 없음';
  const label = trackingStatusLabel(check, verification, true).text;
  if (check.status === 'installed' && verification.state !== 'verified') return `${label} — ${verificationDetail(verification)}`;
  if (check.status === 'installed') return `${label} 마지막 확인 ${new Date(check.checkedAt).toLocaleDateString('ko-KR')}`;
  return label;
}
