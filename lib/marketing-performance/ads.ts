import { prisma } from '@/lib/prisma';
import { isAdsOwner } from '@/lib/ads/access';
import { kstDate } from '@/lib/ads/alerts';
import type { AdsSummary, DataBlock, PerformancePeriod } from '@/types/marketing-performance';
import { dates } from './period';
type Block = DataBlock<AdsSummary, 'not_connected' | 'never_served'>;
/** 크론(app/api/cron/ads-stats)이 매일 다시 읽는 일수 — syncStats(7). 바꾸면 같이 바꿀 것 */
export const STATS_LOOKBACK_DAYS = 7;
const DAY_MS = 86_400_000;
/** 수집이 확인된 날: 캠페인 행이 있는 날 + 마지막 '완전 수집'(statsSyncedAt — 캠페인 묶음을 하나도 빠뜨리지 않았을 때만 갱신,
 *  lib/ads/sync-stats.ts)이 다시 읽은 최근 7일(통계 0이라 행이 없는 날 포함). 그 밖에 행이 없는 날은 미확인으로 둔다. */
function confirmedDays(accountId: string, syncedAt: Date | null, stats: { adAccountId: string; date: Date }[]): Set<string> {
  const days = new Set(stats.filter(s => s.adAccountId === accountId).map(s => s.date.toISOString().slice(0, 10)));
  if (syncedAt) {
    const end = kstDate(syncedAt);
    for (let i = 1; i <= STATS_LOOKBACK_DAYS; i++) days.add(new Date(Date.parse(`${end}T00:00:00Z`) - i * DAY_MS).toISOString().slice(0, 10));
  }
  return days;
}
export async function adsSummary(ownerId: string, period: PerformancePeriod): Promise<Block> {
  if (!isAdsOwner(ownerId)) return { state: 'no_data', reason: 'not_connected' };
  try {
    const accounts = await prisma.adAccount.findMany({ where: { ownerId }, select: { id: true, label: true, status: true, statsSyncedAt: true }, take: 50, orderBy: { id: 'asc' } });
    if (!accounts.length) return { state: 'no_data', reason: 'not_connected' };
    const ids = accounts.map(a => a.id);
    const [stats, firstStats, logs] = await Promise.all([
      prisma.adPerformanceDaily.groupBy({ by: ['adAccountId','date'], where: { ownerId, adAccountId: { in: ids }, entityType: 'campaign', date: { gte: new Date(period.current.from), lte: new Date(period.current.to) } }, _sum: { impCnt: true, clkCnt: true, costKrw: true, ccnt: true } }),
      prisma.adPerformanceDaily.groupBy({ by: ['adAccountId'], where: { ownerId, adAccountId: { in: ids }, entityType: 'campaign' }, _min: { date: true }, _max: { date: true } }),
      prisma.adOperationLog.groupBy({ by: ['adAccountId'], where: { ownerId, adAccountId: { in: ids }, step: 'owner.resume:ad', status: 'ok' }, _min: { createdAt: true } }),
    ]);
    const included = accounts.filter(a => a.status === 'active' || stats.some(s => s.adAccountId === a.id));
    if (!included.length) return { state: 'no_data', reason: 'not_connected' };
    const starts = new Map(included.map(a => {
      const candidates = [firstStats.find(s => s.adAccountId === a.id)?._min.date?.toISOString().slice(0,10), logs.find(l => l.adAccountId === a.id)?._min.createdAt && kstDate(logs.find(l => l.adAccountId === a.id)!._min.createdAt!)].filter((v): v is string => !!v).sort();
      return [a.id, candidates[0] ?? null];
    }));
    const serving = [...starts.values()].filter((v): v is string => !!v).sort()[0] ?? null;
    if (!serving && !stats.length) return { state: 'no_data', reason: 'never_served' };
    const missing = new Set<string>();
    // 포함된 모든 계정을 검사한다. 해제 계정은 마지막 성과 행 뒤(수집이 멈춘 뒤)만 제외하고,
    // 시작일을 모르는 활성 계정은 완전 수집 기록이 한 번도 없으면 기간 전체를 미확인으로 둔다(수집 이력 없음 ≠ 광고 없음)
    for (const a of included) {
      const start = starts.get(a.id);
      const days = dates(period.current.from, period.current.to);
      if (!start) { if (a.status === 'active' && !a.statsSyncedAt) days.forEach(d => missing.add(d)); continue; }
      const last = firstStats.find(s => s.adAccountId === a.id)?._max.date?.toISOString().slice(0, 10) ?? null;
      const end = a.status === 'active' ? period.current.to : last;
      if (!end) continue;
      const checked = confirmedDays(a.id, a.statsSyncedAt, stats);
      for (const day of days) {
        if (day < start || day > end || checked.has(day)) continue;
        missing.add(day);
      }
    }
    const sums = stats.reduce((a, s) => ({ imp_cnt: a.imp_cnt + (s._sum.impCnt ?? 0), clk_cnt: a.clk_cnt + (s._sum.clkCnt ?? 0), cost_krw: a.cost_krw + (s._sum.costKrw ?? 0), ccnt: a.ccnt + (s._sum.ccnt ?? 0) }), { imp_cnt: 0, clk_cnt: 0, cost_krw: 0, ccnt: 0 });
    return { state: 'ok', data: { ...sums, accounts: included.map(a => ({ id: a.id, label: a.label, status: a.status, stats_synced_at: a.statsSyncedAt?.toISOString() ?? null })), coverage: { complete: missing.size === 0, serving_since: serving, missing_days: [...missing].sort() } } };
  } catch (error) {
    console.error('[marketing-performance] ads', { type: error instanceof Error ? error.name : 'unknown' });
    return { state: 'error', code: 'query_failed', retryable: true };
  }
}
