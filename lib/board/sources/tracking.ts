// lib/board/sources/tracking.ts — 전환 추적 근거 → 보드 항목(순수, 계정 단위). 판정은 lib/ads/tracking/check.ts·verify.ts 단일 출처만 쓴다.
// 집계 범위는 MINTEQ가 만든 캠페인 합계이며 특정 페이지·이벤트 검증이 아니다(화면·아침 보고서와 같은 표현).
import type { BoardItem, Evidence } from "@/types/board";
import type { TrackingVerification } from "@/types/ads";
import { TRACKING_FRESH_DAYS, isTrackingTrusted, trackingStatusText, type TrackingCheck } from "@/lib/ads/tracking/check";
import { trackingKey } from "../item-key";

export type TrackingAccountRow = { id: string; label: string; wcsKey: string | null; trackingCheck: unknown };

export function parseCheck(raw: unknown): TrackingCheck | null {
  const c = raw as Partial<TrackingCheck> | null;
  return c && typeof c.status === "string" && typeof c.checkedAt === "string" ? (c as TrackingCheck) : null;
}

const VERIFY_TEXT = (v: TrackingVerification) =>
  v.state === "verified" ? `최근 ${v.windowDays}일 네이버 집계 전환 확인(마지막 ${v.lastConversionDate ?? "—"}, MINTEQ가 만든 캠페인 합계)`
  : v.state === "unverified" ? `최근 ${v.windowDays}일 MINTEQ가 만든 캠페인 합계 전환 0건 — 미검증(설치 실패 아님)`
  : v.basisAt ? "검증 기준 이후 확인할 성과 동기화가 없습니다" : "검증 기준 시각이 없습니다(공통키 저장·설치 확인 뒤부터 검증)";

export function trackingItem(account: TrackingAccountRow, verification: TrackingVerification, now: Date): BoardItem {
  const check = parseCheck(account.trackingCheck);
  const trusted = isTrackingTrusted(check, verification, now);
  const status = check?.status ?? (account.wcsKey ? null : "not_configured");
  const severity: BoardItem["severity"] = trusted ? "info"
    : status === "installed" ? "warning"
    : status === "mismatch" || status === "missing" || status === "unreachable" ? "fail"
    : status === "not_configured" ? "warning" : "unknown";
  const checkAge = check ? now.getTime() - Date.parse(check.checkedAt) : Infinity;
  const evidence: Evidence[] = [
    {
      source: "tracking_check", refId: null, target: check?.url ?? account.label, observedAt: check?.checkedAt ?? null,
      state: !check ? "unknown" : checkAge > TRACKING_FRESH_DAYS * 864e5 ? "stale" : "observed",
      summary: trackingStatusText(check, verification, now) ?? (account.wcsKey ? "설치 확인 기록 없음" : "공통키 미입력"),
      values: { 상태: status, 발견키수: check ? check.foundKeys.length : null },
    },
    {
      source: "ads_performance", refId: null, target: account.label, observedAt: verification.statsSyncedAt,
      state: verification.state === "unknown" ? "unknown" : "limited", summary: VERIFY_TEXT(verification),
      values: { 검증: verification.state, 기간일: verification.windowDays, 마지막전환일: verification.lastConversionDate, 기준시각: verification.basisAt, 범위: "MINTEQ 캠페인 합계" },
    },
  ];
  return {
    key: trackingKey(account.id), kind: "conversion_tracking", title: `전환 추적 — ${account.label}`, severity, evidence,
    settings: [
      { label: "사이트 설치", current: evidence[0].summary, proposed: "사이트에 설치됨(설정한 공통키 일치)", unknown: !check },
      { label: "네이버 집계 검증", current: VERIFY_TEXT(verification), proposed: `최근 ${verification.windowDays}일 전환 집계 확인`, unknown: verification.state === "unknown" },
    ],
    actions: [{
      type: "manual", available: true, blockedReason: null,
      manualSteps: account.wcsKey
        ? ["고객사 사이트에 설치 코드(공통키 포함)가 모든 페이지에 들어갔는지 확인합니다.", "전환 페이지(가입·구매 완료)에 전환 스크립트를 넣습니다.", "설치 후 '설치 다시 확인'을 누르고, 전환이 생기면 다음 성과 동기화 뒤 검증됩니다."]
        : ["광고 계정 화면의 '전환 추적'에서 공통키를 입력합니다.", "설치 코드를 고객사 사이트에 넣은 뒤 설치를 확인합니다."],
      recheck: account.wcsKey ? { label: "설치 다시 확인", endpoint: "PATCH /api/ads/accounts/{id} check_tracking" } : null,
    }],
    latest: null,
  };
}
