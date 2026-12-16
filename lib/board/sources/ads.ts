// lib/board/sources/ads.ts — 광고그룹 도착 경로 근거 → 보드 항목(순수). 소유자 단위 섹션(설계 §9 D3 — 광고 계정과 도메인 연결 근거가 없다).
// 근거: MINTEQ 소재 미러(AdCreative, 이름 mq-{proposalId}-g{n}-c{i} — lib/ads/apply-steps.ts stepAd) + 그 제안 payload의 landingPath.
// 경로가 있으면 비즈채널 주소 + 경로 + UTM, 없으면 비즈채널 주소 그대로·UTM 없음(lib/ads/landing-path.ts finalUrl 규칙).
// MINTEQ가 만들지 않은 소재·이름으로 제안 소재를 찾을 수 없는 소재는 근거 없음(unknown)으로 센다. 기존 소재를 직접 고치는 실행은 없다.
import type { ActionAvailability, BoardItem, Evidence, Observation } from "@/types/board";
import type { ProposalPayload } from "@/types/ads";
import { UTM } from "@/lib/ads/landing-path";
import { groupKey } from "../item-key";

export type GroupRow = { id: string; naverId: string; name: string; adAccountId: string };
export type AccountRow = { id: string; label: string; status: string; businessChannelId: string | null };
export type CreativeRow = { naverId: string; name: string; proposalId: string | null; inspectStatus: string | null; headline: string };
export type LandingCount = { minteq: number; withPath: number; unknown: number; paths: string[] };

const UTM_TEXT = `지정 경로 + UTM(utm_source=${UTM.source}·utm_medium=${UTM.medium}·utm_campaign=${UTM.campaign})`;

/** 소재 1개의 도착 경로: undefined = 근거 없음(MINTEQ 소재가 아니거나 제안에서 찾지 못함), null = 경로 없음, 문자열 = 경로. */
export function landingOf(c: CreativeRow, payloads: ReadonlyMap<string, ProposalPayload>): string | null | undefined {
  if (!c.proposalId) return undefined;
  const payload = payloads.get(c.proposalId);
  const prefix = `mq-${c.proposalId}-g`;
  if (!payload || !c.name.startsWith(prefix)) return undefined;
  const m = /^(\d+)-c(\d+)$/.exec(c.name.slice(prefix.length));
  const creative = m ? payload.groups[Number(m[1]) - 1]?.creatives?.[Number(m[2])] : undefined;
  if (!creative) return undefined;
  return typeof creative.landingPath === "string" && creative.landingPath ? creative.landingPath : null;
}

export function countLanding(creatives: readonly CreativeRow[], payloads: ReadonlyMap<string, ProposalPayload>): LandingCount {
  const out: LandingCount = { minteq: 0, withPath: 0, unknown: 0, paths: [] };
  for (const c of creatives) {
    const l = landingOf(c, payloads);
    if (l === undefined) { out.unknown++; continue; }
    out.minteq++;
    if (l) { out.withPath++; if (!out.paths.includes(l)) out.paths.push(l); }
  }
  return out;
}

/** 실행 전 관측(그룹 소재 미러의 검수 상태) — 최대 20개. */
export function creativeObservations(creatives: readonly CreativeRow[], at: string): Observation[] {
  return creatives.slice(0, 20).map((c) => ({ refId: c.naverId, observedAt: at, value: c.headline.slice(0, 100), status: c.inspectStatus, coverage: null, version: null }));
}

export function landingEvidence(group: GroupRow, count: LandingCount, proposalIds: readonly string[]): Evidence[] {
  const ev: Evidence[] = [{
    source: "ads_mirror", refId: group.naverId, target: group.name, observedAt: null,
    state: count.minteq === 0 ? "unknown" : count.unknown > 0 ? "partial" : "observed",
    summary: count.minteq === 0
      ? "MINTEQ가 만든 소재가 없어 도착 경로 근거가 없습니다"
      : `MINTEQ 소재 ${count.minteq}개 중 도착 경로 지정 ${count.withPath}개${count.unknown ? ` · 근거 없는 소재 ${count.unknown}개` : ""}`,
    values: { MINTEQ소재: count.minteq, 경로지정: count.withPath, 경로없음: count.minteq - count.withPath, 근거없음: count.unknown, 경로: count.paths.slice(0, 3).join(", ") || null },
  }];
  if (proposalIds.length) ev.push({
    source: "ads_proposal", refId: proposalIds[0], target: group.name, observedAt: null, state: "observed",
    summary: `소재를 만든 제안 ${proposalIds.length}건의 도착 경로 설정을 근거로 봤습니다`, values: { 제안수: proposalIds.length },
  });
  return ev;
}

export function adsReadiness(account: AccountRow, executionEnabled: boolean): { draft: string | null; write: string | null } {
  const draft = account.status !== "active" || !account.businessChannelId ? "광고 계정이 연결·활성 상태이고 비즈채널이 선택돼 있어야 합니다" : null;
  return { draft, write: !executionEnabled ? "광고 실행이 꺼져 있습니다" : draft };
}

export function groupItem(group: GroupRow, account: AccountRow, creatives: readonly CreativeRow[], payloads: ReadonlyMap<string, ProposalPayload>, executionEnabled: boolean): BoardItem {
  const count = countLanding(creatives, payloads);
  const proposalIds = [...new Set(creatives.flatMap((c) => (c.proposalId ? [c.proposalId] : [])))];
  const ready = adsReadiness(account, executionEnabled);
  const actions: ActionAvailability[] = [
    { type: "ads_extend_group", available: !ready.draft, blockedReason: ready.draft },
    { type: "ads_extensions", available: !ready.write, blockedReason: ready.write },
  ];
  return {
    key: groupKey(account.id, group.naverId), kind: "ads_group_landing", title: `${account.label} · ${group.name}`,
    severity: count.minteq === 0 ? "unknown" : count.withPath < count.minteq ? "warning" : "info",
    evidence: landingEvidence(group, count, proposalIds),
    settings: [{
      label: "도착 경로",
      current: count.minteq === 0 ? null : count.withPath < count.minteq ? "비즈채널 주소(경로 없음) — UTM 없음" : UTM_TEXT,
      proposed: UTM_TEXT, unknown: count.minteq === 0,
    }],
    actions, latest: null,
  };
}
