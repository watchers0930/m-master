// app/(dashboard)/seo-audit/seo-text.ts
// 요약·순위 상태값을 글자로 바꾸는 순수 함수(재설계 §5.3·§5.4). 판정과 집계는 서버 값만 쓴다.
import type { SourceFreshness } from '@/types/consulting-weekly';
import type { AuditStatus, RankSummary, SeoRankingDTO, TechnicalOverview, TopicBasis } from '@/types/seo';
import type { ReauditDays } from './api';
import { AUDIT_STATUS_META, CHECK_STATUS_META, RANK_STATUS_META, formatDate } from './constants';

export const LOAD_FAILED = '불러오지 못했습니다';
export const NO_RECORD = '수집 기록 없음';
export const TOPIC_UNKNOWN = '현재 주제를 알 수 없음';

/** 0도 뜻이 있는 값이므로 그대로 보인다 */
export const countText = (n: number, unit = '개') => `${n.toLocaleString('ko-KR')}${unit}`;

const OK = 'var(--green-700)';
const WARN = 'var(--amber-700)';
const BAD = '#b91c1c';

export function freshnessText({ state, ageDays }: Pick<SourceFreshness, 'state' | 'ageDays'>): { label: string; color: string } {
  const age = ageDays === null ? '' : ageDays === 0 ? '(1일 미만)' : `(${ageDays}일 전)`;
  switch (state) {
    case 'fresh': return { label: `최신${age}`, color: OK };
    case 'stale': return { label: `오래됨${age}`, color: WARN };
    case 'never_collected': return { label: '완료한 전체 진단 없음', color: WARN };
    case 'not_connected': return { label: '연결 안 됨', color: WARN };
    case 'future': return { label: '시각 확인 필요', color: BAD };
    case 'error': return { label: '확인 실패', color: BAD };
  }
}

/** 기준 진단보다 나중에 시작했지만 기준이 되지 못한 진단(신선도·현재 주제 공용) */
export function newerAttemptText(attempt: { status: AuditStatus; at: string } | null): string | null {
  return attempt && `이후 ${formatDate(attempt.at)} 진단은 ${AUDIT_STATUS_META[attempt.status].label}`;
}

const REAUDIT_CYCLE: Record<NonNullable<ReauditDays>, string> = { 7: '매주', 14: '2주마다', 30: '매달' };
export const reauditText = (days: ReauditDays) => (days === null ? '정기 재진단 꺼짐' : `정기 재진단 ${REAUDIT_CYCLE[days]}`);

/** 점수보다 먼저 보여줄 점검 범위. 1페이지 결과를 사이트 전체처럼 읽지 않게 한다 */
export function crawlScopeText(crawledPages: number | null): string {
  if (crawledPages === null) return '점검 범위 미확인';
  return crawledPages === 1 ? '부분 점검(대표 페이지 1개)' : `${crawledPages.toLocaleString('ko-KR')}페이지 점검`;
}

export function problemCountsText(counts: TechnicalOverview['counts']): string {
  return (['fail', 'warning', 'unknown'] as const).map((s) => `${CHECK_STATUS_META[s].label} ${countText(counts[s])}`).join(' · ');
}

export function topicBasisText(basis: TopicBasis): string {
  return `기준 ${formatDate(basis.createdAt)} 전체 진단(${AUDIT_STATUS_META[basis.status].label})`;
}

/** 1페이지 안·밖. 확인한 기록이 없으면 0으로 쓰지 않는다 */
export function rankHeadline({ inside, outside }: RankSummary): string {
  return inside + outside === 0
    ? '1페이지 확인 기록 없음'
    : `1페이지 안 ${inside.toLocaleString('ko-KR')} · 밖 ${outside.toLocaleString('ko-KR')}`;
}

/** 안·밖에 넣지 않은 나머지. 0인 항목은 뺀다 */
export function rankExtras(r: RankSummary): string[] {
  const parts: [string, number, string][] = [
    ['확인 범위 밖', r.unverified, '건'],
    ['확인 불가', r.inconclusive, '건'],
    ['Labs 값만 있음', r.labsOnly, '개 키워드'],
    ['측정 기록 없음(수집 실패 포함 가능)', r.unmeasured, '개 키워드'],
  ];
  return parts.filter(([, n]) => n > 0).map(([label, n, unit]) => `${label} ${countText(n, unit)}`);
}

export function observedText({ observedFrom, observedTo }: RankSummary): string | null {
  if (!observedFrom || !observedTo) return null;
  const from = formatDate(observedFrom);
  const to = formatDate(observedTo);
  return from === to ? `관측 ${from}` : `관측 ${from} ~ ${to}`;
}

export function checkedRangeText(range: RankSummary['checkedRange']): string | null {
  if (!range) return null;
  return `밖은 상위 ${range.min === range.max ? range.max : `${range.min}~${range.max}`}위까지 확인`;
}

/** 순위 표의 순위 칸(§5.4). 요청 깊이(100)는 확인 범위가 아니므로 쓰지 않는다 */
export function rankCellText(r: Pick<SeoRankingDTO, 'verdict' | 'rank' | 'returnedRange' | 'status'>): string {
  const hasRange = r.returnedRange !== null && r.returnedRange > 0;
  const status = RANK_STATUS_META[r.status].label;
  switch (r.verdict) {
    case 'inside': return r.rank === null ? status : `${r.rank}위 · 1페이지`;
    case 'outside': return hasRange ? `1페이지 밖(상위 ${r.returnedRange}위까지 확인)` : '1페이지 밖';
    case 'unverified':
      if (r.rank !== null) return `${r.rank}위 · 1페이지 여부 미확인`;
      return hasRange ? `확인한 상위 ${r.returnedRange}위 안에서 발견되지 않음` : '확인한 범위에서 발견되지 않음 · 범위 미확인';
    case 'labs': return r.rank === null ? status : `${r.rank}위(Labs 기준)`;
    case 'inconclusive': return status;
  }
}

/** 직접 검색은 수집 시각, Labs 는 데이터 기준 시각이라 뜻이 다르다 */
export function observedCellText(r: Pick<SeoRankingDTO, 'source' | 'capturedAt' | 'sourceObservedAt'>): string {
  if (r.source === 'serp') return `수집 ${formatDate(r.capturedAt)}`;
  return r.sourceObservedAt ? `Labs 기준 ${formatDate(r.sourceObservedAt)}` : `기준일 미확인 · 수집 ${formatDate(r.capturedAt)}`;
}
