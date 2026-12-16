// app/(dashboard)/consulting/board/constants.ts
// 실행 보드 화면 전용 표시 라벨·색상(UI 전용). 판정·비용·비교 상태는 전부 서버 값이며 여기서 계산하지 않는다(minteq 설계 §2.2·§4.5).

import type {
  ActionType,
  BeforeAfter,
  BoardItem,
  BoardItemKind,
  ComparisonState,
  Evidence,
  EvidenceState,
} from '@/types/board';

type Tone = { label: string; color: string; bg: string };

export const BOARD_SECTIONS = [
  { key: 'domain', label: '도메인 항목' },
  { key: 'ads', label: '광고 계정 항목' },
] as const;
export type BoardSection = (typeof BOARD_SECTIONS)[number]['key'];

export const KIND_LABELS: Record<BoardItemKind, string> = {
  seo_check: 'SEO 기술 체크',
  ads_group_landing: '광고 그룹 도착 경로',
  ga4_setup: 'GA4 설정',
  conversion_tracking: '전환 추적',
};

export const SEVERITY_META: Record<BoardItem['severity'], Tone> = {
  fail: { label: '문제', color: '#dc2626', bg: '#fee2e2' },
  warning: { label: '주의', color: 'var(--amber-700)', bg: 'var(--amber-100)' },
  unknown: { label: '근거 부족', color: 'var(--sub)', bg: 'var(--n100)' },
  info: { label: '참고', color: 'var(--blue-400)', bg: 'var(--n100)' },
};

export const EVIDENCE_STATE_META: Record<EvidenceState, Tone> = {
  observed: { label: '관측됨', color: 'var(--green-700)', bg: 'var(--green-100)' },
  stale: { label: '오래됨', color: 'var(--amber-700)', bg: 'var(--amber-100)' },
  not_connected: { label: '연결 안 됨', color: 'var(--sub)', bg: 'var(--n100)' },
  unknown: { label: '미확인', color: 'var(--sub)', bg: 'var(--n100)' },
  partial: { label: '일부만 확인', color: 'var(--amber-700)', bg: 'var(--amber-100)' },
  limited: { label: '제한적 근거', color: 'var(--amber-700)', bg: 'var(--amber-100)' },
};

export const EVIDENCE_SOURCE_LABELS: Record<Evidence['source'], string> = {
  seo_audit: 'SEO 진단',
  ads_mirror: '광고 소재 기록',
  ads_proposal: '광고 제안',
  ads_performance: '광고 성과',
  ga4_binding: 'GA4 연결',
  consulting_report: '컨설팅 리포트',
  tracking_check: '전환 추적 확인',
};

export const ACTION_LABELS: Record<ActionType, string> = {
  seo_reaudit: '같은 설정으로 재진단',
  ads_extend_group: '도착 경로 지정 소재 추가 초안',
  ads_extensions: '확장소재 등록',
};

export const COST_KIND_LABELS = { seo_paid: 'SEO 유료 진단', llm: 'AI 생성', none: '비용 없음' } as const;

export const EXECUTION_STATUS_META: Record<BeforeAfter['executionStatus'], Tone> = {
  executing: { label: '실행 중', color: 'var(--amber-700)', bg: 'var(--amber-100)' },
  executed: { label: '실행 완료', color: 'var(--green-700)', bg: 'var(--green-100)' },
  failed: { label: '실패', color: '#dc2626', bg: '#fee2e2' },
  uncertain: { label: '결과 불확실', color: 'var(--amber-700)', bg: 'var(--amber-100)' },
};

export const COMPARISON_META: Record<ComparisonState, Tone> = {
  pending: { label: '측정 대기', color: 'var(--sub)', bg: 'var(--n100)' },
  comparable: { label: '비교 가능', color: 'var(--green-700)', bg: 'var(--green-100)' },
  caution: { label: '비교 주의', color: 'var(--amber-700)', bg: 'var(--amber-100)' },
  not_comparable: { label: '비교 불가', color: '#dc2626', bg: '#fee2e2' },
};

export const COMPARISON_REASON_LABELS: Record<BeforeAfter['reasons'][number], string> = {
  delay: '실행 뒤 관측이 아직 없음',
  sample_changed: '표본 수가 달라짐',
  period_changed: '비교 기간이 다름',
  version_changed: '점수 기준이 다름',
  missing: '일부 관측 누락',
  conditions_changed: '진단 조건이 다름',
};

/** 관측 status 코드(CheckStatus·TrackingVerificationState 등) → 문구. 모르는 코드는 원문 그대로(숨기지 않음). */
const OBSERVATION_STATUS_LABELS: Record<string, string> = {
  pass: '통과', warning: '주의', fail: '실패', unknown: '근거 부족', not_applicable: '해당 없음',
  verified: '검증됨', unverified: '미검증', APPROVED: '검수 통과', PENDING: '검수 대기', UNDER_REVIEW: '검수 중', DENIED: '반려',
};
export function observationStatusText(status: string): string {
  return OBSERVATION_STATUS_LABELS[status] ?? status;
}

/** ISO → YYYY-MM-DD HH:MM (로컬). 없음·파싱 실패는 '—' */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 관측 값(문자열·숫자·불리언·null) → 텍스트. null 은 0 이 아니라 '—' */
export function formatValue(v: string | number | boolean | null): string {
  if (v === null) return '—';
  if (typeof v === 'boolean') return v ? '예' : '아니오';
  if (typeof v === 'number') return v.toLocaleString('ko-KR');
  return v;
}

/** 실행 결과 참조(resultRef) → 이동할 화면. 서버가 준 ID 만 쓰고 URL 은 인코딩한다. */
export function resultLink(resultRef: Record<string, unknown> | null, domainId: string | null): { href: string; label: string } | null {
  if (!resultRef) return null;
  const { auditId, proposalId } = resultRef as { auditId?: unknown; proposalId?: unknown };
  if (typeof proposalId === 'string' && proposalId) {
    return { href: `/ads/proposals/${encodeURIComponent(proposalId)}`, label: '광고 제안에서 검토·적용' };
  }
  if (typeof auditId === 'string' && auditId && domainId) {
    return { href: `/seo-audit?domainId=${encodeURIComponent(domainId)}`, label: 'SEO 진단에서 결과 보기' };
  }
  return null;
}
