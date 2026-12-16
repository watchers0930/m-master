// lib/board/compare.ts — 실행 전후 관측 연결과 비교 가능성 판정(순수, 읽는 시점 계산 — minteq 설계 §4.5).
// - before: 실행 시점에 고정한 ActionReview.baseline. after: 읽을 때 일괄 조회한 관측(records.ts)으로 계산한다.
// - 서버는 상태와 사유 코드만 내려준다. 효과를 단정하는 문구(개선됨·효과 있음 등)는 만들지 않는다.
// - 판정: pending(실행 미완료·after 없음) / not_comparable(기준 버전·조건 다름, after 판정률 < 90%, 실행 실패) /
//   caution(표본 수 차이 > 20%, 일부 누락) / comparable.
import type { BeforeAfter, ComparisonReason, ComparisonState, ExecutionStatus, Observation } from "@/types/board";
import { scoreView } from "@/lib/seo/score-view";
import { auditChecks, checkObservation, type SeoAuditRow } from "./sources/seo";
import { creativeObservations, type CreativeRow } from "./sources/ads";

export type ReviewRow = {
  id: string; itemKey: string; actionType: string; status: string; failCode: string | null;
  resultRef: unknown; preview: unknown; baseline: unknown; approvedAt: Date; executedAt: Date | null;
};
export type AfterAudit = SeoAuditRow & { domainId: string };
export type AfterData = {
  audits: ReadonlyMap<string, AfterAudit>;
  proposals: ReadonlyMap<string, { status: string }>;
  creatives: ReadonlyMap<string, (CreativeRow & { parentNaverId: string | null })[]>; // proposalId → 소재 미러
  extensions: ReadonlyMap<string, { naverId: string; type: string; inspectStatus: string | null; lastSyncedAt: Date | null }>;
};

const SAMPLE_TOLERANCE = 0.2;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

export function parseObservations(raw: unknown): Observation[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 20).flatMap((o) => {
    const r = obj(o);
    if (typeof r.refId !== "string" || typeof r.observedAt !== "string") return [];
    const value = typeof r.value === "string" || typeof r.value === "number" ? r.value : null;
    return [{ refId: r.refId, observedAt: r.observedAt, value, status: str(r.status), coverage: typeof r.coverage === "number" ? r.coverage : null, version: str(r.version) }];
  });
}

export const refsOf = (review: Pick<ReviewRow, "preview">) => obj(obj(obj(review.preview).target).refs);

/** 결과 참조에서 일괄 조회할 id 모으기(페이지 안 실행 전체 — 쿼리는 종류별 1회). */
export function afterIds(reviews: readonly Pick<ReviewRow, "actionType" | "resultRef">[]) {
  const auditIds = new Set<string>(), proposalIds = new Set<string>(), extensionIds = new Set<string>();
  for (const r of reviews) {
    const ref = obj(r.resultRef);
    if (r.actionType === "seo_reaudit" && str(ref.auditId)) auditIds.add(ref.auditId as string);
    if (r.actionType === "ads_extend_group" && str(ref.proposalId)) proposalIds.add(ref.proposalId as string);
    if (r.actionType === "ads_extensions" && Array.isArray(ref.outcomes))
      for (const o of ref.outcomes) { const id = str(obj(o).naverId); if (id) extensionIds.add(id); }
  }
  return { auditIds: [...auditIds], proposalIds: [...proposalIds], extensionIds: [...extensionIds] };
}

type Judged = { measurement: ComparisonState; reasons: ComparisonReason[]; after: Observation[] };
const pending = (after: Observation[] = []): Judged => ({ measurement: "pending", reasons: ["delay"], after });

function judgeAudit(review: ReviewRow, before: Observation[], data: AfterData): Judged {
  const audit = data.audits.get(str(obj(review.resultRef).auditId) ?? "");
  if (!audit || audit.status === "pending") return pending();
  if (audit.status === "failed") return { measurement: "not_comparable", reasons: ["missing"], after: [] };
  const refs = refsOf(review);
  const check = auditChecks(audit).find((c) => c.key === refs.checkKey);
  const after = [checkObservation(audit, check)];
  const hard: ComparisonReason[] = [], soft: ComparisonReason[] = [];
  if ((before[0]?.version ?? null) !== audit.scoreVersion) hard.push("version_changed");
  const paths = obj(audit.frozenConfig).paths;
  const afterPaths = Array.isArray(paths) ? [...new Set(paths as string[])].sort().join("|") : "";
  if (refs.scope !== audit.scope || (refs.mode ?? "") !== (audit.mode ?? "") || (refs.paths ?? "") !== afterPaths) hard.push("conditions_changed");
  if (!check || scoreView(0, audit.coverage, audit.scoreVersion === "v2" ? "v2" : "v1").kind === "insufficient") hard.push("missing");
  const b = Number(refs.samples), a = check?.evaluatedSamples;
  if (check && Number.isFinite(b) && typeof a === "number" && Math.abs(a - b) > SAMPLE_TOLERANCE * Math.max(b, 1)) soft.push("sample_changed");
  if (audit.status === "partial" && !hard.includes("missing")) soft.push("missing");
  if (hard.length) return { measurement: "not_comparable", reasons: [...new Set([...hard, ...soft])], after };
  return { measurement: soft.length ? "caution" : "comparable", reasons: soft, after };
}

function judgeProposal(review: ReviewRow, data: AfterData): Judged {
  const id = str(obj(review.resultRef).proposalId) ?? "";
  if (data.proposals.get(id)?.status !== "applied") return pending(); // 초안·검토 중 — 네이버 반영 전
  const group = str(refsOf(review).nccAdgroupId);
  const rows = (data.creatives.get(id) ?? []).filter((c) => !group || c.parentNaverId === group);
  const after = creativeObservations(rows, review.executedAt?.toISOString() ?? review.approvedAt.toISOString());
  if (!after.length) return pending();
  return after.some((o) => !o.status) ? { measurement: "caution", reasons: ["missing"], after } : { measurement: "comparable", reasons: [], after };
}

function judgeExtensions(review: ReviewRow, data: AfterData): Judged {
  const outcomes = obj(review.resultRef).outcomes;
  const ids = Array.isArray(outcomes) ? outcomes.flatMap((o) => (str(obj(o).naverId) ? [obj(o).naverId as string] : [])) : [];
  const rows = ids.flatMap((id) => (data.extensions.has(id) ? [data.extensions.get(id)!] : []));
  const at = review.executedAt?.toISOString() ?? review.approvedAt.toISOString();
  const after = rows.slice(0, 20).map((e) => ({ refId: e.naverId, observedAt: e.lastSyncedAt?.toISOString() ?? at, value: e.type, status: e.inspectStatus, coverage: null, version: null }));
  if (!after.length || after.every((o) => !o.status)) return pending(after);
  return after.some((o) => !o.status) || rows.length < ids.length ? { measurement: "caution", reasons: ["missing"], after } : { measurement: "comparable", reasons: [], after };
}

export function compareReview(review: ReviewRow, data: AfterData): BeforeAfter {
  const before = parseObservations(review.baseline);
  const status = (["executing", "executed", "failed", "uncertain"].includes(review.status) ? review.status : "uncertain") as ExecutionStatus;
  const base = { actionId: review.id, executedAt: review.executedAt?.toISOString() ?? null, executionStatus: status, before };
  if (status === "executing") return { ...base, measurement: "pending", reasons: ["delay"], after: [] };
  if (status !== "executed") return { ...base, measurement: "not_comparable", reasons: ["missing"], after: [] };
  const judged = review.actionType === "seo_reaudit" ? judgeAudit(review, before, data)
    : review.actionType === "ads_extend_group" ? judgeProposal(review, data)
    : judgeExtensions(review, data);
  return { ...base, ...judged };
}
