import type { VisitorPeriod, VisitorScopeInfo } from '@/types/visitors';
import { INTERNAL_PREFIXES } from './visitor-rules';
import { kstDate } from '@/lib/ads/alerts';
import { shiftDate as shift, dates as dateList } from '@/lib/marketing-performance/period';
// 날짜 함수는 공용(마케팅 성과)과 같은 것을 쓴다(갭 G9). 방문자 기간은 '오늘까지'라 계산 규칙만 여기서
export { shift, dateList };
export function visitorPeriod(period: VisitorPeriod, excludeInternal: boolean, now: Date): VisitorScopeInfo {
  const today = kstDate(now);
  const d = new Date(today + 'T00:00:00Z');
  const days = period === 'today' ? 1 : period === 'this_week' ? (d.getUTCDay() + 6) % 7 + 1 : period === 'this_month' ? d.getUTCDate() : parseInt(period, 10);
  const from = shift(today, 1 - days), previousTo = shift(from, -1);
  return { period, days, current: { from, to: today }, previous: { from: shift(previousTo, 1 - days), to: previousTo }, timeZone: 'Asia/Seoul', excludeInternal, internalPrefixes: [...INTERNAL_PREFIXES] };
}
