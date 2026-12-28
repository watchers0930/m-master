// app/(dashboard)/visibility/visibility-text.ts
// 표본 상태·비율·기간을 글자로 바꾼다(순수). 판정·할 일 문장은 서버(lib/visibility/insight.ts)가 단일 출처다.

import type { VisibilityQueryDTO } from '@/types/visibility';
import type { EngineCost, QuestionGroup, SampleCounts, VisibilityOverview } from '@/types/visibility-overview';
import { formatRate } from './constants';

export const GROUP_LABELS: Record<QuestionGroup, string> = { brand: '브랜드', service: '서비스 찾기', problem: '문제 해결' };
export const NOT_TARGET = '대상 아님';
export const NOT_MEASURED = '측정 없음';

export const count = (n: number) => n.toLocaleString('ko-KR');

/** 유효 표본이 없을 때의 이유. 위에서부터 첫 일치(설계 규칙 §5.4) */
const REASONS = [
  ['brandExcluded', '평가 제외'],
  ['unresolved', '판정 불가'],
  ['pending', '판정 대기'],
  ['failed', '수집 실패'],
  ['noResult', 'AI 답변 없음'],
] as const;

export interface SampleText {
  mention: string;
  citation: string;
  /** 앞의 두 문구가 말하지 않은 나머지 건수 */
  rest: string[];
}

export function sampleText(c: SampleCounts): SampleText {
  const reason = c.mentionValid > 0 ? undefined : REASONS.find(([key]) => c[key] > 0);
  return {
    mention: c.mentionValid > 0 ? `${count(c.mentioned)}/${count(c.mentionValid)}` : reason?.[1] ?? '미수집',
    citation: c.citationValid > 0 ? `${count(c.cited)}/${count(c.citationValid)}` : NOT_MEASURED,
    rest: REASONS.filter((r) => r !== reason && c[r[0]] > 0).map(([key, label]) => `${label} ${count(c[key])}건`),
  };
}

/** 추세 점은 비율과 분모만 온다. 비율이 '건수 ÷ 분모'라 건수는 정확히 되돌아온다. */
export function rateWithSamples(rate: number | null, valid: number): string {
  if (rate === null || valid === 0) return NOT_MEASURED;
  return `${formatRate(rate)} (${count(Math.round(rate * valid))}/${count(valid)})`;
}

const DAY = 86_400_000;
export const MAX_RANGE_DAYS = 366;
const dayMs = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`);

/** 보내면 서버가 거절할 기간이면 이유, 보내도 되면 null. 최종 검증은 서버가 한다. */
export function rangeProblem(from: string, to: string, today: string): string | null {
  if (!Number.isFinite(dayMs(from)) || !Number.isFinite(dayMs(to))) return '시작일과 종료일을 모두 입력하세요';
  if (from > to) return '시작일이 종료일보다 늦습니다';
  if (to > today) return '종료일은 오늘까지 고를 수 있습니다';
  if ((dayMs(to) - dayMs(from)) / DAY + 1 > MAX_RANGE_DAYS) return `기간은 최대 ${MAX_RANGE_DAYS}일입니다`;
  return null;
}

/** 종료일을 오늘로 늘린다. 최대 기간을 넘으면 시작일을 당긴다. */
export function extendToToday(from: string, today: string): { from: string; to: string } {
  const earliest = new Date(dayMs(today) - (MAX_RANGE_DAYS - 1) * DAY).toISOString().slice(0, 10);
  return { from: from < earliest ? earliest : from, to: today };
}

export type PeriodMatch = 'same' | 'different' | 'unknown';

/** AI 유입에 쓸 일수와 가시성 기간과의 일치 여부. 판정은 서버가 하므로 요약 없이 기간을 직접 골랐으면 알 수 없다. 서버 기본 기간은 30일이다. */
export function inflowPeriod(filters: VisibilityOverview['filters'] | undefined, customRange: boolean): { days: 7 | 30 | 90; match: PeriodMatch } {
  if (filters) return { days: filters.inflowDays, match: filters.inflowSamePeriod ? 'same' : 'different' };
  return { days: 30, match: customRange ? 'unknown' : 'same' };
}

const won = (krw: number) => (krw > 0 && krw < 1 ? '1원 미만' : `약 ${count(Math.round(krw))}원`);

/** 질문 1회 수집 비용 안내. 예약액은 서버 값 그대로, 평균은 대상 엔진 모두 기록이 있을 때만 더한다. */
export function captureCostText(query: Pick<VisibilityQueryDTO, 'engines' | 'captureReserve'>, costs: EngineCost[] | null): { reserve: string; actual: string } {
  const averages = query.engines.map((engine) => costs?.find((c) => c.engine === engine)?.averageKrw);
  const known = averages.filter((v): v is number => v !== undefined);
  return {
    reserve: `예산 예약 참고액 ${count(query.captureReserve.totalKrw)}원 · 실제 청구액 및 상한 아님`,
    actual: known.length > 0 && known.length === averages.length
      ? `최근 30일 공급사 비용 평균 ${won(known.reduce((a, b) => a + b, 0))}(판정 모델 비용 제외)`
      : '실제 예상 비용 확인 불가',
  };
}
