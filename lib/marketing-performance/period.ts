import { kstDate } from '@/lib/ads/alerts';
import type { PerformanceDays, PerformancePeriod } from '@/types/marketing-performance';

export function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
}
export function performancePeriod(days: PerformanceDays, now = new Date()): PerformancePeriod {
  const to = shiftDate(kstDate(now), -1);
  const from = shiftDate(to, 1 - days);
  const previousTo = shiftDate(from, -1);
  return { days, current: { from, to }, previous: { from: shiftDate(previousTo, 1 - days), to: previousTo }, time_zone: 'Asia/Seoul' };
}
export function dates(from: string, to: string): string[] {
  const result: string[] = [];
  for (let d = from; d <= to; d = shiftDate(d, 1)) result.push(d);
  return result;
}
