export type Ga4UnavailableReason = 'not_configured' | 'unmapped' | 'domain_required' | 'binding_disabled';
export type Ga4ErrorCode = 'invalid_credentials' | 'credential_storage_error' | 'permission_denied' | 'quota_exceeded' | 'timeout' | 'upstream_error' | 'invalid_query';
export type Ga4CredentialSource = 'service_account' | 'owner_oauth' | 'env_oauth' | 'legacy_file';
export interface Ga4Provenance {
  ownerId: string; domainId: string; bindingId: string; propertyId: string; host: string;
  credentialSource: Ga4CredentialSource; collectedAt: string;
  range: { startDate: string; endDate: string }; timeZone: string | null; queryVersion: string;
  completeness: 'complete' | 'partial';
  quality: { thresholded?: boolean; sampled?: boolean; truncatedRows?: boolean; dataLossFromOtherRow?: boolean };
  /** 'stream' = realtime: GA4 Realtime has no hostName, so the figure is stream-wide (may include test hosts). */
  scopeLevel?: Ga4ScopeLevel;
  /** 성공 전에 실패한 자격증명 후보(예: owner_oauth 복호화 실패 후 env_oauth로 대체) — 대체 사실을 숨기지 않는다 */
  credentialFallbacks?: { source: Ga4CredentialSource; code: Ga4ErrorCode }[];
}
export type Ga4ScopeLevel = 'host' | 'stream';
export type Ga4Result<T> =
  | { status: 'success'; data: T; provenance: Ga4Provenance }
  | { status: 'unavailable'; reason: Ga4UnavailableReason }
  | { status: 'error'; code: Ga4ErrorCode; retryable: boolean; attempts?: { source: Ga4CredentialSource; code: Ga4ErrorCode }[] };
export interface Ga4BlockMeta {
  range: { startDate: string; endDate: string };
  time_zone: string | null;
  completeness: 'complete' | 'partial';
  quality: { thresholded: boolean; sampled: boolean; truncated_rows: boolean; data_loss_from_other_row: boolean };
}
export type Ga4Block<T> =
  | { state: 'ok'; data: T; collected_at: string; host: string; property_id: string; scope_level?: Ga4ScopeLevel; meta?: Ga4BlockMeta }
  | { state: Ga4UnavailableReason }
  | { state: 'error'; code: Ga4ErrorCode; retryable: boolean };
export interface Ga4Scope {
  ownerId: string; domainId: string; bindingId: string; propertyId: string; host: string;
  streamId?: string | null;
  allowedSources: Ga4CredentialSource[]; conversionEvents: string[];
}
// Preserve the shared frontend import while keeping implementation in lib.
export { toGa4Block } from '@/lib/ga4/block';
