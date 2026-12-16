// types/board.ts — 실행 보드 계약 타입(minteq 설계 §2.2 정본). 바꾸려면 설계서를 먼저 고친다.
// 서버(lib/board/*, app/api/consulting/board/**)와 화면(app/(dashboard)/consulting/board/**)이 함께 쓴다.

export type BoardItemKind = "seo_check" | "ads_group_landing" | "ga4_setup" | "conversion_tracking";
/** 형식(정본): seo_check:{domainId}:{checkKey} | ads_group_landing:{adAccountId}:{nccAdgroupId}
 *            | ga4_setup:{domainId} | conversion_tracking:{adAccountId} */
export type BoardItemKey = string;

export type EvidenceState = "observed" | "stale" | "not_connected" | "unknown" | "partial" | "limited";
export interface Evidence {
  source: "seo_audit" | "ads_mirror" | "ads_proposal" | "ads_performance" | "ga4_binding" | "consulting_report" | "tracking_check";
  refId: string | null; // auditId·proposalId·reportId 등
  target: string; // URL·그룹명·속성 ID(표시용, 비밀값 금지)
  observedAt: string | null;
  state: EvidenceState;
  summary: string; // 서버가 만든 사용자용 한 줄
  values: Record<string, string | number | boolean | null>; // ≤12
}

export interface SettingRow { label: string; current: string | null; proposed: string | null; unknown: boolean }

export type ActionType = "seo_reaudit" | "ads_extend_group" | "ads_extensions";
export interface ActionAvailability {
  type: ActionType | "manual";
  available: boolean;
  blockedReason: string | null; // 예: "광고 실행이 꺼져 있습니다", "검증된 비용 상한 없음"
  manualSteps?: string[]; // type=manual일 때 수동 안내(≤6)
  recheck?: { label: string; endpoint: "PATCH /api/ads/accounts/{id} check_tracking" | "GET /api/consulting/board" } | null;
}

export type ComparisonState = "pending" | "comparable" | "caution" | "not_comparable";
export interface Observation {
  refId: string; // auditId·kstDate 등
  observedAt: string;
  value: string | number | null;
  status: string | null; // CheckStatus·TrackingVerificationState 등
  coverage: number | null;
  version: string | null;
}
export type ExecutionStatus = "executing" | "executed" | "failed" | "uncertain";
export type ComparisonReason = "delay" | "sample_changed" | "period_changed" | "version_changed" | "missing" | "conditions_changed";
export interface BeforeAfter {
  actionId: string;
  executedAt: string | null;
  executionStatus: ExecutionStatus;
  measurement: ComparisonState; // 실행 완료와 측정 완료는 별개
  reasons: ComparisonReason[];
  before: Observation[];
  after: Observation[];
}

export interface BoardItem {
  key: BoardItemKey;
  kind: BoardItemKind;
  title: string;
  severity: "fail" | "warning" | "unknown" | "info";
  evidence: Evidence[];
  settings: SettingRow[];
  actions: ActionAvailability[];
  latest: BeforeAfter | null; // 가장 최근 실행의 전후
}

export interface BoardPage { items: BoardItem[]; nextCursor: string | null; generatedAt: string }

export interface ActionPreview {
  itemKey: BoardItemKey;
  actionType: ActionType;
  target: { label: string; refs: Record<string, string> }; // domainId·adAccountId·nccAdgroupId
  changes: SettingRow[]; // 정확한 변경 내용
  cost: { kind: "seo_paid" | "llm" | "none"; estimateKrw: number | null; basis: string; quotedAt: string; unknownReason: string | null };
  externalWrite: boolean; // 네이버·공급자에 쓰거나 유료 호출하는가
  followUp: string | null; // 예: "초안이 만들어지며, 네이버 반영은 광고 제안 화면에서 검토·적용합니다"
  evidenceHash: string;
  previewHash: string; // 위 전체(정규화) sha256
}

export interface ActionRecord {
  id: string;
  itemKey: BoardItemKey;
  actionType: ActionType;
  status: ExecutionStatus;
  failCode: string | null;
  resultRef: Record<string, unknown> | null;
  approvedAt: string;
  executedAt: string | null;
  comparison: BeforeAfter;
}
