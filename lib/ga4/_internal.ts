export type Period = '7d' | '30d' | '90d' | '365d' | 'today' | 'yesterday' | 'this_week' | 'this_month';
export interface DimensionValue {
  value?: string | null;
}

export interface MetricValue {
  value?: string | null;
}

export interface ReportRow {
  dimensionValues?: DimensionValue[] | null;
  metricValues?: MetricValue[] | null;
}


export function kstNow(): Date {
  return new Date(Date.now() + 9 * 60 * 60 * 1000);
}

export function parseNum(v: string | null | undefined) {
  return parseFloat(v ?? '0') || 0;
}

export function toYMD(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export { toYMD as ymd };

export function periodToDates(period: Period) {
  switch (period) {
    case 'today':
      return { startDate: 'today', endDate: 'today' };
    case 'yesterday':
      return { startDate: 'yesterday', endDate: 'yesterday' };
    case 'this_week': {
      const now = kstNow();
      const diff = now.getDay() === 0 ? 6 : now.getDay() - 1;
      const mon = new Date(now);
      mon.setDate(now.getDate() - diff);
      return { startDate: toYMD(mon), endDate: 'today' };
    }
    case 'this_month': {
      const now = kstNow();
      return { startDate: toYMD(new Date(now.getFullYear(), now.getMonth(), 1)), endDate: 'today' };
    }
    case '7d':
      return { startDate: '7daysAgo', endDate: 'today' };
    case '30d':
      return { startDate: '30daysAgo', endDate: 'today' };
    case '90d':
      return { startDate: '90daysAgo', endDate: 'today' };
    case '365d':
      return { startDate: '365daysAgo', endDate: 'today' };
  }
}

export { invalidateGa4Credentials as invalidateDbCredentials } from "./auth";
