// lib/board/preview.ts — 실행 미리보기 계산(순수: 읽어 온 근거 → 정확한 대상·변경·비용·해시). DB·외부 호출·유료 호출 없음.
// previewHash = 미리보기 전체(견적 시각 제외)의 정규화 sha256 — 근거·제안·비용·확장소재 내용이 바뀌면 해시가 바뀐다(실행 시 409 preview_changed).
// 실행에 필요한 내부 값(ExecPlan)은 미리보기와 같은 근거에서 함께 만든다 — 승인한 것과 다른 내용으로 실행할 수 없다.
import type { ActionPreview, Observation, SettingRow } from "@/types/board";
import type { RunInput } from "@/lib/seo/plan";
import type { SeoCheckResult } from "@/types/seo";
import type { AdsExtensionApplyInput } from "@/schemas/ads-extension";
import type { ReauditPlan } from "@/lib/seo/reaudit-quote";
import { quoteOperations } from "@/lib/seo/reaudit-quote";
import { toNaverBodies, type ExtensionBody } from "@/lib/ads/extensions/rules";
import { VisibilityError } from "@/lib/visibility/errors";
import { boardHash } from "./hash";
import { actionUnavailable } from "./errors";
import { checkObservation, observedAt, type SeoAuditRow } from "./sources/seo";
import { adsReadiness, countLanding, creativeObservations } from "./sources/ads";
import type { GroupSource } from "./context";
import { formatKrw } from "@/lib/utils/krw";

export type ExecPlan =
  | { type: "seo_reaudit"; domainId: string; input: RunInput; scope: string }
  | { type: "ads_extend_group"; accountId: string; nccAdgroupId: string; seeds: string[] }
  | { type: "ads_extensions"; groupRowId: string; extensions: AdsExtensionApplyInput };
export type Built = { preview: ActionPreview; baseline: Observation[]; domainId: string | null; exec: ExecPlan };
type Draft = Omit<ActionPreview, "previewHash" | "evidenceHash">;

const SCOPE_TEXT: Record<string, string> = { full: "전체 진단", technical: "기술 진단", research: "키워드 조사", ranking: "순위" };

export function finalize(draft: Draft, evidence: unknown, input: unknown = null): ActionPreview {
  const evidenceHash = boardHash(evidence);
  const { quotedAt: _quotedAt, ...cost } = draft.cost; // 견적 시각은 매번 달라 해시에서 뺀다
  void _quotedAt;
  const previewHash = boardHash({ ...draft, cost, evidenceHash, inputHash: input === null ? null : boardHash(input) });
  return { ...draft, evidenceHash, previewHash };
}

export function seoPreview(itemKey: string, domain: { id: string; url: string }, audit: SeoAuditRow, check: SeoCheckResult | undefined,
  plan: ReauditPlan, pending: boolean, now: Date): Built {
  if (!check) throw actionUnavailable("최신 진단에 이 항목이 없습니다 — 목록을 새로 고치세요");
  if (pending) throw actionUnavailable("진행 중인 진단이 있습니다");
  if (!plan.ok) throw actionUnavailable(plan.reason);
  const quote = quoteOperations(plan.ops, plan.market);
  if (quote.estimateKrw === null) throw new VisibilityError("rate_limited", "검증된 비용 상한이 없어 실행을 보류했습니다.", 429);
  const { input, scope } = plan;
  const paths = input.paths ? [...new Set(input.paths)].sort() : [];
  const same = (label: string, value: string): SettingRow => ({ label, current: value, proposed: value, unknown: false });
  const keywords = input.keywordIds?.length ?? 0;
  const draft: Draft = {
    itemKey, actionType: "seo_reaudit",
    target: {
      label: `${domain.url} — ${check.label} 재진단`,
      refs: { domainId: domain.id, auditId: audit.id, checkKey: check.key, scope, mode: audit.mode ?? "", paths: paths.join("|"), samples: String(check.evaluatedSamples ?? "") },
    },
    changes: [
      // 보드 재진단은 기술 진단으로 좁힌다(reauditPlan technicalOnly) — 현재는 직전 진단 범위, 제안은 실제로 돌릴 범위
      { label: "실행", current: null, proposed: `직전 진단의 기술 점검 설정(수집 방식·페이지)으로 ${SCOPE_TEXT[scope] ?? scope} 1회`, unknown: false },
      { label: "진단 범위", current: SCOPE_TEXT[audit.scope] ?? audit.scope, proposed: SCOPE_TEXT[scope] ?? scope, unknown: false },
      same("수집 방식", input.mode === "crawl" ? "사이트 수집(최대 20페이지)" : `지정 페이지 ${paths.length || 1}개(${(paths.length ? paths : ["/"]).slice(0, 5).join(", ")})`),
      // 엔진·순위 키워드는 기술 진단에서 쓰지 않는다(키워드 발견·순위 수집 없음 — 그래서 견적이 실제 상한)
      ...(scope === "technical" ? [] : [same("엔진", (input.engines ?? []).join(", ") || "시장 기본값"), same("순위 키워드", keywords ? `고른 키워드 ${keywords}개` : "자동(발견 결과 기준)")]),
    ],
    cost: {
      kind: "seo_paid", estimateKrw: quote.estimateKrw,
      basis: quote.basis.map((b) => `${b.operation} ${b.units}단위 ${formatKrw(b.krw)}`).join(" · ") + " (검증된 단가의 예약 상한)",
      quotedAt: now.toISOString(), unknownReason: null,
    },
    externalWrite: true,
    // 보드에서 시작한 진단은 SEO 진단 화면의 자동 이어가기 대상이 아니다(그 화면에서 시작한 진단만) — 15분 크론(seo-resume)이 무료 직접 확인까지 처리한다
    followUp: "새 진단이 만들어지고 15분 안에 자동으로 처리됩니다. 바로 보려면 SEO 진단 화면에서 이 진단을 열어 '이어 하기'를 누르세요.",
  };
  const evidence = { auditId: audit.id, observedAt: observedAt(audit), checkKey: check.key, status: check.status, detail: check.detail, coverage: audit.coverage, version: audit.scoreVersion };
  const runInput: RunInput = { ...input };
  delete runInput.trigger; // 보드 실행은 사람이 승인한 진단이다(정기 재진단 표시를 붙이지 않는다)
  return {
    preview: finalize(draft, evidence), baseline: [checkObservation(audit, check)], domainId: domain.id,
    exec: { type: "seo_reaudit", domainId: domain.id, input: runInput, scope },
  };
}

function landingEvidence(src: GroupSource) {
  return {
    group: src.group.naverId, landing: countLanding(src.creatives, src.payloads),
    seeds: src.seeds, // 실행에 쓰는 씨앗 전체(표시 문자열은 300자로 잘린다 — 잘린 뒤쪽 변경도 해시를 바꿔야 한다, codex 12-16 MED)
    creatives: src.creatives.map((c) => [c.naverId, c.inspectStatus ?? null]).sort(),
  };
}

export function extendPreview(itemKey: string, src: GroupSource, now: Date): Built {
  const ready = adsReadiness(src.account, true);
  if (ready.draft) throw actionUnavailable(ready.draft);
  if (!src.seeds.length) throw actionUnavailable("이 광고그룹의 키워드 기록이 없어 초안의 씨앗을 만들 수 없습니다");
  const count = countLanding(src.creatives, src.payloads);
  const draft: Draft = {
    itemKey, actionType: "ads_extend_group",
    target: { label: `${src.account.label} · ${src.group.name}`, refs: { adAccountId: src.account.id, nccAdgroupId: src.group.naverId } },
    changes: [
      { label: "실행", current: null, proposed: `광고그룹 '${src.group.name}'에 소재 추가 초안 생성(검토 대기 — 네이버 반영 없음)`, unknown: false },
      { label: "씨앗 키워드", current: null, proposed: src.seeds.join(", ").slice(0, 300), unknown: false },
      { label: "도착 경로", current: count.minteq === 0 ? null : `MINTEQ 소재 ${count.minteq}개 중 경로 지정 ${count.withPath}개`, proposed: "제안 화면에서 소재마다 경로 지정(지정하면 UTM 자동 부착)", unknown: count.minteq === 0 },
    ],
    cost: {
      kind: "llm", estimateKrw: null, basis: "AI 생성 비용은 생성 후 실제 사용량으로 정산됩니다(월 예산 한도를 넘으면 생성하지 않음)",
      quotedAt: now.toISOString(), unknownReason: "생성 전에는 AI 비용을 미리 산정할 수 없습니다",
    },
    externalWrite: true,
    followUp: "초안이 만들어지며, 도착 경로 지정과 네이버 반영은 광고 제안 화면에서 검토·적용합니다",
  };
  return {
    preview: finalize(draft, landingEvidence(src)), baseline: creativeObservations(src.creatives, now.toISOString()), domainId: null,
    exec: { type: "ads_extend_group", accountId: src.account.id, nccAdgroupId: src.group.naverId, seeds: src.seeds },
  };
}

const EXT_LABEL: Record<string, string> = { HEADLINE: "추가제목", DESCRIPTION: "홍보문구", SUB_LINKS: "서브링크" };
function bodyText(b: { type: string; adExtension?: unknown; content?: unknown }): string {
  const v = (b.adExtension ?? b.content) as Record<string, unknown> | { name?: string; final?: string }[] | null;
  if (Array.isArray(v)) return v.map((l) => `${l?.name ?? ""} → ${l?.final ?? ""}`).join(" · ").slice(0, 300);
  if (v && typeof v === "object") return String(v.headline ?? v.description ?? "").slice(0, 300);
  return "";
}

export function extensionsPreview(itemKey: string, src: GroupSource, extensions: AdsExtensionApplyInput | undefined, executionEnabled: boolean, now: Date): Built {
  const ready = adsReadiness(src.account, executionEnabled);
  if (ready.write) throw actionUnavailable(ready.write);
  const bodies: ExtensionBody[] = extensions ? toNaverBodies(extensions) : [];
  if (!bodies.length) throw actionUnavailable("등록할 확장소재 내용이 필요합니다 — 광고 그룹 화면에서 작성합니다");
  const existing = new Map(src.extensions.map((e) => [e.type, e]));
  const draft: Draft = {
    itemKey, actionType: "ads_extensions",
    target: { label: `${src.account.label} · ${src.group.name}`, refs: { adAccountId: src.account.id, nccAdgroupId: src.group.naverId } },
    changes: bodies.map((b) => {
      const cur = existing.get(b.type);
      return { label: EXT_LABEL[b.type] ?? b.type, current: cur ? bodyText(cur) || null : null, proposed: bodyText(b), unknown: false };
    }),
    cost: { kind: "none", estimateKrw: 0, basis: "확장소재 자체 비용 없음(클릭 비용은 기존 광고와 같음)", quotedAt: now.toISOString(), unknownReason: null },
    externalWrite: true,
    followUp: "네이버 검수 후 노출됩니다. MINTEQ가 이미 등록한 유형은 덮어쓰지 않습니다",
  };
  const normalized = { headline: extensions?.headline?.trim() || undefined, promo: extensions?.promo?.trim() || undefined,
    subLinks: extensions?.subLinks?.length ? extensions.subLinks.map((l) => ({ name: l.name.trim(), url: l.url.trim() })) : undefined };
  const evidence = { ...landingEvidence(src), extensions: src.extensions.map((e) => [e.type, e.naverId, e.inspectStatus ?? null]) };
  const baseline: Observation[] = src.extensions.filter((e) => e.naverId).slice(0, 20).map((e) => ({
    refId: e.naverId as string, observedAt: now.toISOString(), value: e.type, status: e.inspectStatus, coverage: null, version: null }));
  return {
    preview: finalize(draft, evidence, bodies), baseline, domainId: null,
    exec: { type: "ads_extensions", groupRowId: src.group.id, extensions: normalized },
  };
}
