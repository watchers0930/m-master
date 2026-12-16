// lib/board/context.ts — 보드 근거 읽기(I/O). 목록(items.ts)과 미리보기·실행(preview.ts·execute.ts)이 같은 읽기를 쓴다(근거가 한 곳에서 온다).
// 모든 쿼리는 ownerId 범위. 위조된 itemKey의 구성 id(도메인·계정·그룹)는 여기서 다시 조회하고, 남의 것·없는 것은 똑같이 404.
import { prisma } from "@/lib/prisma";
import type { ProposalPayload } from "@/types/ads";
import { normalizedKeyword } from "@/lib/seo/keywords";
import { reauditInput } from "@/lib/seo/reaudit";
import { boardNotFound } from "./errors";
import type { SeoAuditRow } from "./sources/seo";
import type { AccountRow, CreativeRow, GroupRow } from "./sources/ads";

/** 보드 SEO 항목의 출처: 기술 진단(full·technical) 중 최신 완료·부분 완료 1건. */
export const BOARD_AUDIT_SCOPES = ["full", "technical"];
const BOARD_AUDIT_STATUSES = ["completed", "partial"];
const AUDIT_SELECT = {
  id: true, scope: true, mode: true, status: true, scoreVersion: true, coverage: true, checks: true,
  createdAt: true, completedAt: true, frozenConfig: true,
} as const;

export type SeoSource = {
  domain: { id: string; url: string; market: string };
  audit: SeoAuditRow | null;
  pending: boolean;
  alive: Map<string, string>; // 기준 진단이 고른 순위 키워드 중 남은 것(id → 정규화 키워드)
};

export async function loadSeoSource(ownerId: string, domainId: string): Promise<SeoSource> {
  const domain = await prisma.domain.findFirst({ where: { id: domainId, ownerId }, select: { id: true, url: true, market: true } });
  if (!domain) throw boardNotFound();
  const [audit, pending] = await Promise.all([
    prisma.seoAudit.findFirst({
      where: { domainId, domain: { ownerId }, scope: { in: BOARD_AUDIT_SCOPES }, status: { in: BOARD_AUDIT_STATUSES } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: AUDIT_SELECT,
    }),
    prisma.seoAudit.count({ where: { domainId, status: "pending" } }),
  ]);
  const ids = audit ? reauditInput(domainId, audit.frozenConfig, "-").keywordIds ?? [] : [];
  const keywords = ids.length
    ? await prisma.seoKeyword.findMany({ where: { id: { in: ids }, domainId, domain: { ownerId } }, select: { id: true, keyword: true } })
    : [];
  return { domain, audit, pending: pending > 0, alive: new Map(keywords.map((k) => [k.id, normalizedKeyword(k.keyword)])) };
}

export async function loadGa4Source(ownerId: string, domainId: string) {
  const [binding, report] = await Promise.all([
    prisma.ga4Binding.findFirst({ where: { domainId, ownerId }, select: { status: true, lastErrorCode: true, lastCheckedAt: true, propertyId: true, conversionEvents: true } }),
    prisma.consultingReport.findFirst({
      where: { domainId, ownerId, status: "completed" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, createdAt: true, inputSnapshot: true },
    }),
  ]);
  return { binding, report };
}

export const ACCOUNT_SELECT = {
  id: true, label: true, status: true, businessChannelId: true, wcsKey: true, trackingCheck: true, trackingBasisAt: true, statsSyncedAt: true,
} as const;
const CREATIVE_SELECT = { naverId: true, name: true, proposalId: true, inspectStatus: true, headline: true, parentNaverId: true, adAccountId: true } as const;

/** 그룹들의 소재 미러 + 그 소재를 만든 제안 payload(그룹 수와 무관하게 쿼리 2회). */
export async function loadGroupEvidence(ownerId: string, groups: readonly GroupRow[]) {
  if (!groups.length) return { creatives: new Map<string, CreativeRow[]>(), payloads: new Map<string, ProposalPayload>() };
  const rows = await prisma.adCreative.findMany({
    where: { ownerId, adAccountId: { in: [...new Set(groups.map((g) => g.adAccountId))] }, parentNaverId: { in: groups.map((g) => g.naverId) } },
    select: CREATIVE_SELECT, orderBy: [{ naverId: "asc" }], take: 2000,
  });
  const creatives = new Map<string, CreativeRow[]>();
  for (const c of rows) {
    const k = `${c.adAccountId}:${c.parentNaverId}`;
    creatives.set(k, [...(creatives.get(k) ?? []), c]);
  }
  const proposalIds = [...new Set(rows.flatMap((c) => (c.proposalId ? [c.proposalId] : [])))];
  const proposals = proposalIds.length ? await prisma.adProposal.findMany({ where: { ownerId, id: { in: proposalIds } }, select: { id: true, payload: true } }) : [];
  const payloads = new Map(proposals.map((p) => {
    const payload = p.payload as ProposalPayload | null;
    return [p.id, payload && Array.isArray(payload.groups) ? payload : { groups: [] }] as const;
  }));
  return { creatives, payloads };
}

export type GroupSource = {
  account: AccountRow; group: GroupRow; creatives: CreativeRow[]; payloads: Map<string, ProposalPayload>;
  seeds: string[]; extensions: { type: string; content: unknown; inspectStatus: string | null; naverId: string | null }[];
};

/** 광고그룹 항목 1개의 근거(미리보기·실행용). 계정·그룹 모두 ownerId로 다시 조회한다. */
export async function loadGroupSource(ownerId: string, adAccountId: string, nccAdgroupId: string): Promise<GroupSource> {
  const account = await prisma.adAccount.findFirst({ where: { id: adAccountId, ownerId }, select: { id: true, label: true, status: true, businessChannelId: true } });
  if (!account) throw boardNotFound();
  const group = await prisma.adGroup.findFirst({
    where: { ownerId, adAccountId, naverId: nccAdgroupId }, select: { id: true, naverId: true, name: true, adAccountId: true },
  });
  if (!group) throw boardNotFound();
  const [evidence, keywords, extensions] = await Promise.all([
    loadGroupEvidence(ownerId, [group]),
    prisma.adKeyword.findMany({ where: { ownerId, adAccountId, parentNaverId: nccAdgroupId }, select: { keyword: true }, orderBy: { naverId: "asc" }, take: 200 }),
    prisma.adExtension.findMany({ where: { ownerId, adAccountId, parentNaverId: nccAdgroupId }, select: { type: true, content: true, inspectStatus: true, naverId: true }, orderBy: { type: "asc" } }),
  ]);
  // 그룹 확장 초안의 씨앗 = 이 그룹의 키워드 미러(수동 씨앗 상한 25개·40자 — schemas/ads-proposal.ts).
  const seeds = [...new Set(keywords.map((k) => k.keyword.trim()).filter((k) => k.length > 0 && k.length <= 40))].slice(0, 25);
  return { account, group, creatives: evidence.creatives.get(`${adAccountId}:${nccAdgroupId}`) ?? [], payloads: evidence.payloads, seeds, extensions };
}
