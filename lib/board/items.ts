// lib/board/items.ts — 보드 목록(GET /api/consulting/board, 설계 §3.1). 근거 출처별 일괄 쿼리 → 순수 어댑터(sources/*) → 최근 실행 전후(records.ts).
// 항목별 DB 호출·외부 API 호출 없음. 도메인 섹션 = SEO 체크 + GA4(도메인 소유 확인, 남의 것 404), 광고 섹션 = 소유자 단위(설계 §9 D3).
// 커서는 불투명 문자열(base64url JSON). 광고 기능 허용목록 밖 사용자의 광고 섹션은 빈 목록이다(존재 비노출).
import { prisma } from "@/lib/prisma";
import type { BoardItem, BoardPage } from "@/types/board";
import type { BoardQuery } from "@/schemas/board";
import { isAdsOwner } from "@/lib/ads/access";
import { isExecutionEnabled } from "@/lib/ads/execution";
import { verificationFor } from "@/lib/ads/tracking/verify";
import { quoteOperations, reauditPlan } from "@/lib/seo/reaudit-quote";
import { ACCOUNT_SELECT, loadGa4Source, loadGroupEvidence, loadSeoSource } from "./context";
import { BoardError } from "./errors";
import { latestByItem } from "./records";
import { seoItems, type ReauditState } from "./sources/seo";
import { ga4Item } from "./sources/ga4";
import { trackingItem } from "./sources/tracking";
import { groupItem } from "./sources/ads";

const ACCOUNT_LIMIT = 50;
const SEVERITY_ORDER: Record<BoardItem["severity"], number> = { fail: 0, warning: 1, unknown: 2, info: 3 };

const encode = (v: Record<string, string>) => Buffer.from(JSON.stringify(v)).toString("base64url");
function decode(cursor: string | undefined, field: "k" | "g"): string | null {
  if (!cursor) return null;
  try {
    const v = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as Record<string, unknown>;
    if (typeof v[field] === "string" && (v[field] as string).length <= 200) return v[field] as string;
  } catch { /* 아래 400 */ }
  throw new BoardError("bad_cursor", "목록 위치가 올바르지 않습니다. 처음부터 다시 불러오세요.", 400);
}

async function withLatest(ownerId: string, items: BoardItem[]): Promise<BoardItem[]> {
  const latest = await latestByItem(ownerId, items.map((i) => i.key));
  return items.map((i) => ({ ...i, latest: latest.get(i.key) ?? null }));
}

async function domainSection(ownerId: string, domainId: string, cursor: string | undefined, limit: number, now: Date): Promise<BoardPage> {
  const after = decode(cursor, "k");
  const src = await loadSeoSource(ownerId, domainId); // 남의 도메인 404
  const ga4 = await loadGa4Source(ownerId, domainId);
  const items: BoardItem[] = [];
  if (src.audit) {
    const plan = reauditPlan(src.domain, { id: src.audit.id, domainId, scope: src.audit.scope, frozenConfig: src.audit.frozenConfig }, src.alive, now.toISOString().slice(0, 10), { technicalOnly: true });
    const state: ReauditState = {
      pending: src.pending, planReason: plan.ok ? null : plan.reason,
      costReason: plan.ok && quoteOperations(plan.ops, plan.market).estimateKrw === null ? "검증된 비용 상한이 없어 실행을 보류합니다" : null,
    };
    items.push(...seoItems(src.domain, src.audit, state, now));
  }
  items.push(ga4Item(domainId, ga4.binding, ga4.report));
  const sorted = items.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.key.localeCompare(b.key));
  const start = after === null ? 0 : sorted.findIndex((i) => i.key === after) + 1;
  if (after !== null && start === 0) throw new BoardError("bad_cursor", "목록이 바뀌었습니다. 처음부터 다시 불러오세요.", 400);
  const page = sorted.slice(start, start + limit);
  const more = start + limit < sorted.length;
  return { items: await withLatest(ownerId, page), nextCursor: more ? encode({ k: page[page.length - 1].key }) : null, generatedAt: now.toISOString() };
}

async function adsSection(ownerId: string, cursor: string | undefined, limit: number, now: Date): Promise<BoardPage> {
  const afterGroup = decode(cursor, "g");
  if (!isAdsOwner(ownerId)) return { items: [], nextCursor: null, generatedAt: now.toISOString() };
  const accounts = await prisma.adAccount.findMany({ where: { ownerId }, select: ACCOUNT_SELECT, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: ACCOUNT_LIMIT });
  const items: BoardItem[] = [];
  if (afterGroup === null && accounts.length) { // 계정 단위 항목은 첫 페이지에만
    const verification = await verificationFor(ownerId, accounts, now);
    for (const a of accounts) { const v = verification.get(a.id); if (v) items.push(trackingItem(a, v, now)); }
  }
  const room = Math.max(1, limit - items.length);
  const groups = accounts.length ? await prisma.adGroup.findMany({
    where: { ownerId, adAccountId: { in: accounts.map((a) => a.id) }, ...(afterGroup ? { id: { gt: afterGroup } } : {}) },
    select: { id: true, naverId: true, name: true, adAccountId: true }, orderBy: { id: "asc" }, take: room + 1,
  }) : [];
  const page = groups.slice(0, room);
  const { creatives, payloads } = await loadGroupEvidence(ownerId, page);
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const enabled = isExecutionEnabled();
  for (const g of page) items.push(groupItem(g, byId.get(g.adAccountId)!, creatives.get(`${g.adAccountId}:${g.naverId}`) ?? [], payloads, enabled));
  return {
    items: await withLatest(ownerId, items),
    nextCursor: groups.length > room ? encode({ g: page[page.length - 1].id }) : null,
    generatedAt: now.toISOString(),
  };
}

export async function boardPage(ownerId: string, q: BoardQuery, now: Date = new Date()): Promise<BoardPage> {
  if (q.section === "domain") return domainSection(ownerId, q.domainId as string, q.cursor, q.limit, now);
  return adsSection(ownerId, q.cursor, q.limit, now);
}
