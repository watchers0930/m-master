// lib/ads/extensions/sync.ts — 확장소재 검수 상태 동기화(minteq 설계 §2.2 '확장소재 동기화'·§3.7). 네이버 쓰기 없음.
// - applyExtensionSnapshot: 네이버 목록 응답을 MINTEQ 미러(ad_extensions created)에 쓰는 유일한 writer(목록 조회 list.ts·크론 공용).
//   조건부 갱신: (계정, naverId, status='created') AND (last_synced_at IS NULL OR last_synced_at < fetchedAt). fetchedAt = 네이버 응답을
//   받기 직전 시각 — 더 늦게 읽은 결과가 먼저 쓰였으면 이 결과는 건너뛴다(오래된 값이 최신 값을 덮지 않는다). 한 문장(쿼리 1회).
//   쓰는 컬럼: 크론 = inspect_status·last_synced_at만(writeUserLock false), 목록 조회 = user_lock도(writeUserLock true).
// - syncExtensionInspect(ads-inspect 크론): 대상 선정 DB 1회(검수 중 = inspect_status null·PENDING·UNDER_REVIEW, 계정당 그룹 30개,
//   동기화가 오래된 그룹부터 — last_synced_at NULLS FIRST로 공정하게 순환). 그룹마다 GET /ncc/ad-extensions 1회(유형 전부 한 번에).
//   계정 안 동시성 2, 계정 사이는 차례로. 응답에 없는 ID는 값을 보존한다(missing으로 센다).
//   형식 오류·시간초과·5xx·한도는 그 그룹만 건너뛴다(errors). 인증 실패는 withAccountClient → markInvalidKey 정책으로 계정 처리를 멈춘다.
//   마감(deadline)이 지나면 남은 그룹은 다음 주기로(deferred — 오래된 것부터라 밀리지 않는다).
// - 새로 DENIED가 된 행은 기존 ads.inspect_denied 알림(dedupeKey = naverId, sync-inspect.ts와 같은 규칙)을 1건 남긴다.
import type { AdAccount } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { NaverAdsError, type NaverAdsClient } from "@/lib/external/naver-searchad";
import { prisma } from "@/lib/prisma";
import { UTC_NOW, utcTimestamp } from "@/lib/sql-time";
import { withAccountClient, type AdsDeps } from "../account-core";
import { queueAlert } from "../alerts";
import { AdsHttpError } from "../http";
import { listNaverExtensions } from "./apply";

export const MAX_GROUPS_PER_ACCOUNT = 30;
export const GROUP_CONCURRENCY = 2;
const PENDING = ["PENDING", "UNDER_REVIEW"];

export type ExtensionSnapshotItem = { naverId: string; inspectStatus: string | null; userLock?: boolean | null };
export type SnapshotResult = { updated: number; skippedStale: number; denied: string[] };
export type ExtensionSyncSummary = { accounts: number; groups: number; updated: number; skippedStale: number; missing: number; errors: number; deferred: number };
export type ExtensionSyncDeps = AdsDeps & { clock?: () => number };

/** 조건부 writer. denied = 이번 갱신으로 새로 DENIED가 된 naverId(이미 DENIED였던 것은 빠진다). */
export async function applyExtensionSnapshot(
  adAccountId: string, snapshot: readonly ExtensionSnapshotItem[], fetchedAt: Date, opts: { writeUserLock: boolean },
): Promise<SnapshotResult> {
  const byId = new Map(snapshot.map((s) => [s.naverId, s])); // 같은 id가 두 번 오면 마지막 값(한 문장이 같은 행을 두 번 건드리지 않게)
  if (byId.size === 0) return { updated: 0, skippedStale: 0, denied: [] };
  const values = [...byId.values()].map((s) => Prisma.sql`(${s.naverId}::text, ${s.inspectStatus}::text, ${s.userLock ?? null}::boolean)`);
  const lock = opts.writeUserLock ? Prisma.sql`, user_lock = t.user_lock` : Prisma.empty;
  const [r] = await prisma.$queryRaw<{ matched: number; updated: number; denied: string[] | null }[]>`
    WITH input(naver_id, inspect_status, user_lock) AS (VALUES ${Prisma.join(values)}),
    target AS (
      SELECT e.id, e.inspect_status AS old_status, i.inspect_status, i.user_lock
      FROM ad_extensions e JOIN input i ON i.naver_id = e.naver_id
      WHERE e.ad_account_id = ${adAccountId} AND e.status = 'created'
    ),
    upd AS (
      UPDATE ad_extensions e SET inspect_status = t.inspect_status${lock}, last_synced_at = ${utcTimestamp(fetchedAt)}, updated_at = ${UTC_NOW}
      FROM target t
      WHERE e.id = t.id AND e.ad_account_id = ${adAccountId} AND e.status = 'created' AND (e.last_synced_at IS NULL OR e.last_synced_at < ${utcTimestamp(fetchedAt)})
      RETURNING e.naver_id, t.old_status, e.inspect_status
    )
    SELECT (SELECT count(*) FROM target)::int AS matched, (SELECT count(*) FROM upd)::int AS updated,
           (SELECT array_agg(naver_id) FROM upd WHERE inspect_status = 'DENIED' AND old_status IS DISTINCT FROM 'DENIED') AS denied`;
  return { updated: r.updated, skippedStale: r.matched - r.updated, denied: r.denied ?? [] };
}

/** 새 반려마다 1건(같은 날 같은 naverId는 큐가 합친다). 알림 큐 실패는 동기화 결과를 막지 않는다. */
export async function alertDeniedExtensions(adAccountId: string, naverIds: readonly string[], now: Date): Promise<void> {
  for (const naverId of naverIds) {
    try {
      await queueAlert(adAccountId, "ads.inspect_denied", { entity: "extension", naverId }, { now: () => now, dedupeKey: naverId });
    } catch (error) {
      console.error("[ads] extension inspect_denied alert queue failed", { type: error instanceof Error ? error.name : "unknown" });
    }
  }
}

type Target = { accountId: string; groupId: string; naverIds: string[] };

/** 대상 선정(쿼리 1회): 이 계정들의 검수 중 확장소재를 그룹으로 묶어, 계정마다 동기화가 오래된 그룹부터 MAX_GROUPS_PER_ACCOUNT개. */
async function pendingGroups(accountIds: readonly string[]): Promise<Target[]> {
  if (accountIds.length === 0) return [];
  const rows = await prisma.$queryRaw<{ account_id: string; group_id: string; naver_ids: string[] }[]>`
    SELECT account_id, group_id, naver_ids FROM (
      SELECT e.ad_account_id AS account_id, e.parent_naver_id AS group_id, array_agg(e.naver_id ORDER BY e.naver_id) AS naver_ids,
             row_number() OVER (PARTITION BY e.ad_account_id
               ORDER BY bool_or(e.last_synced_at IS NULL) DESC, min(e.last_synced_at) ASC, e.parent_naver_id) AS rn
      FROM ad_extensions e JOIN ad_accounts a ON a.id = e.ad_account_id AND a.owner_id = e.owner_id
      WHERE e.ad_account_id = ANY(${accountIds}::text[]) AND a.status = 'active' AND e.status = 'created' AND e.naver_id IS NOT NULL
        AND (e.inspect_status IS NULL OR e.inspect_status = ANY(${PENDING}::text[]))
      GROUP BY e.ad_account_id, e.parent_naver_id
    ) g WHERE rn <= ${MAX_GROUPS_PER_ACCOUNT} ORDER BY account_id, rn`;
  return rows.map((r) => ({ accountId: r.account_id, groupId: r.group_id, naverIds: r.naver_ids }));
}

/** 그룹 1개: 목록 1회 → 조건부 쓰기. 인증 실패만 던진다(계정 중단), 나머지 오류는 그 그룹만 건너뛴다. */
async function syncGroup(client: NaverAdsClient, account: AdAccount, t: Target, deps: AdsDeps, sum: ExtensionSyncSummary): Promise<void> {
  const fetchedAt = (deps.now ?? (() => new Date()))();
  let list;
  try {
    list = (await listNaverExtensions(client, t.groupId)).filter((e) => e.delFlag !== true && e.status !== "DELETED");
  } catch (error) {
    if (error instanceof NaverAdsError && error.reason === "ads_auth_failed") throw error;
    const reason = error instanceof NaverAdsError ? error.reason : error instanceof AdsHttpError ? error.code : error instanceof Error ? error.name : "unknown";
    console.error("[ads] extension inspect group skipped", { accountId: account.id, reason });
    sum.errors++;
    return;
  }
  const seen = new Set(list.map((e) => e.nccAdExtensionId));
  const missing = t.naverIds.filter((id) => !seen.has(id));
  if (missing.length) { sum.missing += missing.length; console.warn("[ads] extension inspect ids missing", { accountId: account.id, count: missing.length }); }
  const r = await applyExtensionSnapshot(account.id, list.map((e) => ({ naverId: e.nccAdExtensionId, inspectStatus: e.inspectStatus ?? null })), fetchedAt, { writeUserLock: false });
  sum.updated += r.updated;
  sum.skippedStale += r.skippedStale;
  await alertDeniedExtensions(account.id, r.denied, fetchedAt);
}

/** 크론 단계. accounts = 심사 동기화가 이미 읽은 active 계정(다시 읽지 않는다). deadline = 이 시각(clock 기준) 이후로는 새 그룹을 시작하지 않는다. */
export async function syncExtensionInspect(accounts: readonly AdAccount[], deadline: number, deps: ExtensionSyncDeps = {}): Promise<ExtensionSyncSummary> {
  const clock = deps.clock ?? Date.now;
  const sum: ExtensionSyncSummary = { accounts: 0, groups: 0, updated: 0, skippedStale: 0, missing: 0, errors: 0, deferred: 0 };
  const targets = await pendingGroups(accounts.map((a) => a.id));
  for (const account of accounts) {
    const mine = targets.filter((t) => t.accountId === account.id);
    if (mine.length === 0) continue;
    if (clock() > deadline) { sum.deferred += mine.length; continue; }
    sum.accounts++;
    try {
      await withAccountClient(account, deps, async (client) => {
        // 동시성 2 작업자. 한쪽이 던지면(인증 실패·DB 오류) 둘 다 새 그룹을 멈추고, 둘이 끝난 뒤 그 오류를 던진다(떠도는 호출 없음).
        let next = 0, stop: { error: unknown } | null = null;
        const worker = async () => {
          while (next < mine.length && !stop) {
            const t = mine[next++];
            if (clock() > deadline) { sum.deferred++; continue; }
            sum.groups++;
            try { await syncGroup(client, account, t, deps, sum); } catch (error) { stop ??= { error }; }
          }
        };
        await Promise.all(Array.from({ length: Math.min(GROUP_CONCURRENCY, mine.length) }, worker));
        if (stop) throw (stop as { error: unknown }).error;
      });
    } catch (error) {
      const reason = error instanceof NaverAdsError ? error.reason : error instanceof Error ? error.name : "unknown";
      console.error("[ads] extension inspect account failed", { accountId: account.id, reason });
      sum.errors++;
    }
  }
  return sum;
}
