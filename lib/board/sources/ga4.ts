// lib/board/sources/ga4.ts — GA4 설정 근거 → 보드 항목(순수). 기존 Ga4Binding 상태와 최신 컨설팅 sourceStatus(ga4)만 쓴다 — 새 점검기는 만들지 않는다(설계 F18).
// 미연결을 0이나 성공으로 표시하지 않는다.
import type { BoardItem, Evidence, EvidenceState } from "@/types/board";
import { ga4Limitation } from "@/lib/consulting/ga4-evidence";
import { ga4Key } from "../item-key";

export type Ga4BindingRow = { status: string; lastErrorCode: string | null; lastCheckedAt: Date | null; propertyId: string; conversionEvents: string[] };
export type Ga4ReportRow = { id: string; createdAt: Date; inputSnapshot: unknown };
type SourceStatus = { source?: unknown; status?: unknown; observedAt?: unknown; reason?: unknown };

const BINDING_TEXT: Record<string, string> = { verified: "연결·권한 확인됨", pending: "연결 확인 대기", error: "연결 오류", disabled: "연결 비활성화" };

function reportStatus(report: Ga4ReportRow | null): SourceStatus | null {
  const list = (report?.inputSnapshot as { sourceStatus?: unknown } | null)?.sourceStatus;
  return Array.isArray(list) ? ((list as SourceStatus[]).find((s) => s && s.source === "ga4") ?? null) : null;
}

export function ga4Item(domainId: string, binding: Ga4BindingRow | null, report: Ga4ReportRow | null): BoardItem {
  const evidence: Evidence[] = [];
  const state: EvidenceState = !binding ? "not_connected" : binding.status === "verified" ? "observed" : binding.status === "pending" ? "unknown" : "limited";
  evidence.push({
    source: "ga4_binding", refId: null, target: binding?.propertyId ?? "GA4 속성 없음", observedAt: binding?.lastCheckedAt?.toISOString() ?? null, state,
    summary: !binding ? "GA4가 연결되지 않았습니다 — 유입·전환 근거가 없습니다(0이 아니라 미확인)."
      : binding.lastErrorCode ? `${BINDING_TEXT[binding.status] ?? binding.status} — ${ga4Limitation(binding.lastErrorCode)}`
      : BINDING_TEXT[binding.status] ?? binding.status,
    values: { 상태: binding?.status ?? "not_connected", 오류코드: binding?.lastErrorCode ?? null, 전환이벤트수: binding ? binding.conversionEvents.length : null },
  });
  const rs = reportStatus(report);
  if (report && rs) {
    const st = String(rs.status);
    evidence.push({
      source: "consulting_report", refId: report.id, target: "최신 컨설팅 입력",
      observedAt: typeof rs.observedAt === "string" ? rs.observedAt : report.createdAt.toISOString(),
      state: st === "available" ? "observed" : st === "partial" ? "partial" : st === "error" ? "limited" : "not_connected",
      summary: st === "available" ? "컨설팅 생성 시 GA4 데이터를 받았습니다" : `컨설팅 생성 시 GA4: ${typeof rs.reason === "string" ? ga4Limitation(rs.reason) : st}`,
      values: { 상태: st, 사유: typeof rs.reason === "string" ? rs.reason : null },
    });
  }
  const noEvents = !!binding && binding.status === "verified" && binding.conversionEvents.length === 0;
  const severity: BoardItem["severity"] = !binding || binding.status === "pending" ? "unknown" : binding.status === "error" ? "fail" : binding.status === "disabled" || noEvents ? "warning" : "info";
  const steps = !binding
    ? ["설정 > GA4 연결에서 이 도메인의 GA4 속성을 연결합니다.", "서비스 계정에 GA4 속성 '뷰어' 권한을 줍니다.", "가입·구매 등 주요 전환 이벤트를 지정합니다."]
    : binding.status === "verified"
      ? noEvents ? ["GA4 연결 설정에서 가입·구매 등 주요 전환 이벤트를 지정합니다."] : ["현재 설정을 유지합니다. 다음 컨설팅 생성 때 근거로 쓰입니다."]
      : ["GA4 연결 설정에서 속성 ID와 서비스 계정 권한을 확인합니다.", "확인 후 연결 확인을 다시 실행합니다."];
  return {
    key: ga4Key(domainId), kind: "ga4_setup", title: "GA4 연결·전환 이벤트", severity, evidence,
    settings: [
      { label: "GA4 연결", current: binding ? BINDING_TEXT[binding.status] ?? binding.status : null, proposed: "연결·권한 확인됨", unknown: !binding },
      { label: "전환 이벤트", current: binding ? (binding.conversionEvents.slice(0, 5).join(", ") || "지정 안 됨") : null, proposed: "가입·구매 등 주요 이벤트 지정", unknown: !binding },
    ],
    actions: [{ type: "manual", available: true, blockedReason: null, manualSteps: steps.slice(0, 6), recheck: { label: "근거 새로 고침", endpoint: "GET /api/consulting/board" } }],
    latest: null,
  };
}
