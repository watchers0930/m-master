import type { ReportCost } from '@/types/consulting';
export function reportCost(row: { ledgerId: string | null; status: string; costKrw: number; reservedKrw: number }): ReportCost {
  if (row.ledgerId) return { state: row.status === 'uncertain' ? 'booked_estimate' : 'settled', krw: row.costKrw };
  if (row.status === 'generating') return { state: 'pending' };
  if (row.status === 'failed' && row.reservedKrw === 0) return { state: 'not_charged' };
  return { state: 'unconfirmed' };
}
