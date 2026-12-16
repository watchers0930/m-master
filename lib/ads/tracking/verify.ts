// lib/ads/tracking/verify.ts — 네이버 집계(ccnt)로 본 전환 추적 검증(minteq 설계 §2.2·§4.4). 판정의 유일한 지점이다.
// 소비처: 광고 계정 DTO(account-core·overview), '제안 전체 켜기' 경고(화면), 아침 보고서(lib/ops/report/checks/ads.ts), 실행 보드.
// - 일괄 조회: 계정 N개당 쿼리 1회. (owner_id, ad_account_id) 쌍으로 함께 거른다 — 위임된 다른 소유자의 행이 섞이지 않게.
//   기존 인덱스 [ownerId, adAccountId, date](schema.prisma AdPerformanceDaily)를 쓴다.
// - 기간: 최근 TRACKING_VERIFY_WINDOW_DAYS(30)일과 기준 시각(tracking_basis_at)의 KST 날짜 중 늦은 날부터. 기준 이전 전환은 근거가 아니다.
// - 판정(순수 함수 judgeVerification)
//   · unknown   : 기준 없음 | 계정 비활성 | 기간 안 성과 동기화 없음(기준 날짜 이후를 수집한 동기화가 없음)
//   · verified  : 기간 안 ccnt > 0 관측(엔티티 종류 무관 — 캠페인 행이 계정 합계, 키워드·그룹 행은 그 일부)
//   · unverified: 기준 이후 날짜를 수집한 동기화가 성공했고 기간 안 ccnt 합 0(설치 실패를 뜻하지 않는다)
// - 성과 수집은 어제(KST)까지만 받는다. 그래서 '기준 이후 동기화' = 동기화 시각의 KST 날짜가 기준 KST 날짜보다 뒤(그 동기화가 기준 날짜를 수집함).
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { TrackingVerification } from "@/types/ads";
import { kstDate } from "../alerts";

/** 검증 기간(일, 설계 §9 D4). 성과 재수집은 최근 7일만 갱신하므로 앞부분은 과거 수집값이다. */
export const TRACKING_VERIFY_WINDOW_DAYS = 30;
const DAY_MS = 86_400_000;

export type VerifyAccount = { id: string; status: string; trackingBasisAt: Date | null; statsSyncedAt: Date | null };
export type OwnedVerifyAccount = VerifyAccount & { ownerId: string };
type Db = Pick<Prisma.TransactionClient, "$queryRaw">;

/** 기간 시작 KST 날짜: 오늘(KST) − windowDays 와 기준 다음 KST 날짜 중 늦은 날.
 *  성과는 일별 합계라 기준일 당일 전환은 설정 변경 전후를 가를 수 없다 → 기준 다음 날부터만 근거로 본다(codex 12-16 MED). */
export function windowStart(basisAt: Date, now: Date): string {
  const floor = kstDate(new Date(now.getTime() - TRACKING_VERIFY_WINDOW_DAYS * DAY_MS));
  const basis = kstDate(new Date(basisAt.getTime() + DAY_MS));
  return basis > floor ? basis : floor;
}

/** 순수 판정. lastConversionDate = 기준 이후·기간 안 ccnt > 0 최신 날짜(조회하지 않은 계정은 null). */
export function judgeVerification(account: VerifyAccount, lastConversionDate: string | null, now: Date): TrackingVerification {
  const base = {
    windowDays: TRACKING_VERIFY_WINDOW_DAYS, scope: "account" as const,
    basisAt: account.trackingBasisAt?.toISOString() ?? null, statsSyncedAt: account.statsSyncedAt?.toISOString() ?? null,
  };
  const basis = account.trackingBasisAt;
  if (!basis || account.status !== "active") return { ...base, state: "unknown", lastConversionDate: null };
  if (lastConversionDate) return { ...base, state: "verified", lastConversionDate };
  const synced = account.statsSyncedAt;
  // 성과 수집은 어제까지 받는다 → 기준 다음 날(근거 시작일)의 집계를 본 동기화는 그 다음 날 이후에 돈 것뿐이다
  const syncedAfterBasis = !!synced && kstDate(synced) > kstDate(new Date(basis.getTime() + DAY_MS));
  const syncedInWindow = !!synced && now.getTime() - synced.getTime() <= TRACKING_VERIFY_WINDOW_DAYS * DAY_MS;
  return { ...base, state: syncedAfterBasis && syncedInWindow ? "unverified" : "unknown", lastConversionDate: null };
}

/** 여러 소유자의 계정을 한 번에(아침 보고서). 쿼리 1회 — 기준이 있는 active 계정만 조회한다(나머지는 판정상 unknown). */
export async function verificationForAccounts(accounts: readonly OwnedVerifyAccount[], now: Date = new Date(), db: Db = prisma): Promise<Map<string, TrackingVerification>> {
  const queried = accounts.filter((a) => a.status === "active" && a.trackingBasisAt);
  const last = new Map<string, string>();
  if (queried.length > 0) {
    const rows = await db.$queryRaw<{ id: string; last: string }[]>`
      SELECT p.ad_account_id AS id, to_char(max(p.date), 'YYYY-MM-DD') AS last
      FROM ad_performance_daily p
      JOIN unnest(${queried.map((a) => a.ownerId)}::text[], ${queried.map((a) => a.id)}::text[],
                  ${queried.map((a) => windowStart(a.trackingBasisAt as Date, now))}::date[]) AS t(owner_id, account_id, since)
        ON p.owner_id = t.owner_id AND p.ad_account_id = t.account_id AND p.date >= t.since
      WHERE p.ccnt > 0
      GROUP BY p.ad_account_id`;
    for (const r of rows) last.set(r.id, r.last);
  }
  return new Map(accounts.map((a) => [a.id, judgeVerification(a, last.get(a.id) ?? null, now)]));
}

/** 한 소유자의 계정들(계정 DTO·보드). 계정 N개당 쿼리 1회. */
export function verificationFor(ownerId: string, accounts: readonly VerifyAccount[], now: Date = new Date(), db: Db = prisma): Promise<Map<string, TrackingVerification>> {
  return verificationForAccounts(accounts.map((a) => ({ ...a, ownerId })), now, db);
}
