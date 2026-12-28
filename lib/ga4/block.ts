import type { Ga4Result, Ga4Block } from '@/types/ga4';
export function toGa4Block<T>(result: Ga4Result<T>): Ga4Block<T> {
  if (result.status === 'success') return { state: 'ok', data: result.data, collected_at: result.provenance.collectedAt, host: result.provenance.host, property_id: result.provenance.propertyId,
    meta: { range: result.provenance.range, time_zone: result.provenance.timeZone, completeness: result.provenance.completeness, quality: { thresholded: !!result.provenance.quality.thresholded, sampled: !!result.provenance.quality.sampled, truncated_rows: !!result.provenance.quality.truncatedRows, data_loss_from_other_row: !!result.provenance.quality.dataLossFromOtherRow } },
    ...(result.provenance.scopeLevel ? { scope_level: result.provenance.scopeLevel } : {}) };
  if (result.status === 'unavailable') return { state: result.reason };
  return { state: 'error', code: result.code, retryable: result.retryable };
}
