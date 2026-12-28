// app/(dashboard)/consulting/weekly-text.ts
// 주간 판단·신선도·비용의 표시 문구(순수). 값의 판정과 계산은 서버가 하고 여기서는 글자로만 바꾼다.
import { formatKrw } from '@/lib/utils/krw';
import { formatDate } from './constants';
import type {
  ConsultingStatus, FreshnessState, ReportCost, SourceFreshness, WeeklyDestination, WeeklyEvidence,
} from './types';

const KST = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

/** ISO 시각 → 한국 시간 'YYYY-MM-DD HH:mm'. 없거나 해석할 수 없으면 '—' */
export function formatKst(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : KST.format(d);
}

/**
 * 관측·수집 '시각' → 한국 날짜. 기간의 양 끝(range·period)에는 쓰지 않는다 —
 * 그 값은 UTC 하루 경계(…T23:59:59.999Z)로 적은 달력 날짜라 변환하면 하루 밀린다(constants.formatDate).
 */
export function formatKstDate(iso: string | null | undefined): string {
  return formatKst(iso).slice(0, 10);
}

/** 지표 기간. 서버는 시점 관측(CPC 등)을 같은 시각의 양 끝으로 보낸다 — 이때만 시각으로 읽는다 */
export function periodText({ from, to }: { from: string; to: string }): string {
  const format = from === to && from.includes('T') ? formatKstDate : formatDate;
  return `${format(from)} ~ ${format(to)}`;
}

/** 완료 시각과 요청 시각은 뜻이 달라 이름을 나눈다 */
export function reportTime(r: { status: ConsultingStatus; createdAt: string; generatedAt: string | null }): string {
  return r.status === 'completed' && r.generatedAt
    ? `생성 완료 ${formatKst(r.generatedAt)}`
    : `요청 ${formatKst(r.createdAt)}`;
}

export function costText(cost: ReportCost): string {
  switch (cost.state) {
    case 'settled': return formatKrw(cost.krw);
    case 'booked_estimate': return `${formatKrw(cost.krw)}(예약액으로 처리, 실제 청구액 미확인)`;
    case 'not_charged': return '비용 없음(예약 해제)';
    case 'pending': return '생성 중';
    case 'unconfirmed': return '비용 미확정';
  }
}

/** null 은 0 이 아니라 '—' */
export function evidenceValueText(e: Pick<WeeklyEvidence, 'value' | 'unit'>): string {
  if (e.value === null) return '—';
  return e.unit === '원' ? formatKrw(e.value) : `${e.value.toLocaleString('ko-KR')}${e.unit}`;
}

export const EVIDENCE_SOURCE_LABELS: Record<WeeklyEvidence['source'], string> = { ga4: 'GA4', ads: '광고' };

export const DESTINATION_LINKS: Record<WeeklyDestination, { href: string; label: string }> = {
  analytics: { href: '/analytics', label: '마케팅 성과 보기' },
  settings: { href: '/settings', label: '설정 열기' },
  ads: { href: '/ads', label: '광고 관리 열기' },
};

export const FRESHNESS_SOURCES: Record<SourceFreshness['source'], { label: string; basis: string }> = {
  seo: { label: 'SEO', basis: '마지막 전체 진단 완료' },
  geo: { label: 'GEO', basis: '마지막 정상 수집' },
  ga4: { label: 'GA4', basis: '이 화면의 조회' },
};

const OK = 'var(--green-700)';
const WARN = 'var(--amber-700)';
const BAD = '#b91c1c';
export const FRESHNESS_META: Record<FreshnessState, { label: string; color: string }> = {
  fresh: { label: '정상', color: OK },
  stale: { label: '오래됨', color: WARN },
  never_collected: { label: '수집 기록 없음', color: WARN },
  not_connected: { label: '연결 안 됨', color: WARN },
  error: { label: '조회 실패', color: BAD },
  future: { label: '시각 확인 필요', color: BAD },
};

/** 경과 일수는 서버 값만 쓴다. 시각이 없는 상태에는 시각을 만들지 않는다 */
export function freshnessDetail(item: SourceFreshness): string | null {
  if (!item.observedAt) return null;
  const age = item.ageDays === null ? '' : item.ageDays === 0 ? ' · 1일 미만' : ` · ${item.ageDays}일 지남`;
  return `${FRESHNESS_SOURCES[item.source].basis} ${formatKst(item.observedAt)}${age}`;
}

export function newerAttemptText(item: SourceFreshness): string | null {
  if (!item.newerAttempt) return null;
  const { status, at } = item.newerAttempt;
  return `이후 진단은 ${status === 'partial' ? '일부만 완료' : '실패'}(${formatKst(at)})`;
}
