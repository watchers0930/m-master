// lib/ops/report/checks/ads.ts — 네이버 검색광고: 지출 감시 생존, 비즈머니, 어제 성과(기록 유무 구분), 미발송 알림, 실제 노출 경로.
// - '노출 가능' = 켜진 캠페인 → 그 아래 켜진 그룹 → 그 그룹의 켜지고 심사 통과한 키워드와 소재가 함께 있는 경로가 하나라도 있을 때
//   (항목별 개수만 보면 서로 다른 그룹의 키워드·소재로 '노출 가능' 오판 — codex MED). 2026-11-26 캠페인만 켜져 노출 0이던 사례가 출발점.
// - 확장소재 있는 그룹 수(MINTEQ 등록분, ad_extensions)도 한 줄로 보인다(판정 단계는 바꾸지 않는다).
// - 전환 추적(4.5단계 + minteq 설계 §4.4): 설치·검증 상태 한 줄. 판정은 lib/ads/tracking/verify.ts 한 곳(계정 전체 1회 일괄 조회 —
//   화면·실행 경고와 같은 결과). 노출 중인데 '미검증'(기간 안 전환 0)과 'unknown'(기준·동기화 없음)은 둘 다 주의이고 문구를 구분한다.
//   계정 집계이며 특정 페이지·이벤트 검증이 아니다.
// - 심사 동기화·성과 수집 크론의 생존은 checks/crons.ts가 본다(여기서는 성과 행이 없으면 '0'이 아니라 '기록 없음').
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { kstDate, MAX_ATTEMPTS } from "@/lib/ads/alerts";
import { ago, krw, type CheckContext, type CheckResult } from "../types";
import { isTrackingTrusted, readTrackingCheck, trackingStatusText, TRACKING_LABEL } from "@/lib/ads/tracking/check";
import { TRACKING_VERIFY_WINDOW_DAYS, verificationForAccounts } from "@/lib/ads/tracking/verify";
import type { TrackingVerification } from "@/types/ads";

export const GUARD_STALE_MINUTES = 90; // 감시는 30분마다 — 3회 연속 빠지면 이상
export const BIZMONEY_WARN_KRW = 10000;
export const MAX_ACCOUNTS = 100;

type Account = {
  id: string; owner_id: string; label: string; status: string; last_guard_at: Date | null; last_bizmoney_krw: number | null; wcs_key: string | null; tracking_check: unknown;
  tracking_basis_at: Date | null; stats_synced_at: Date | null;
};
type State = {
  c_on: number; c_total: number; g_on: number; g_total: number; k_on: number; k_total: number; r_on: number; r_total: number; serving: boolean;
  g_ext: number;
};
type Perf = { rows: number; cost: number; clk: number; ccnt: number; imp: number };

export async function checkAds({ now }: CheckContext, db: Pick<Prisma.TransactionClient, "$queryRaw"> = prisma): Promise<CheckResult> {
  const base = { key: "ads", title: "네이버 검색광고" };
  const [{ total }] = await db.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM ad_accounts`;
  if (!total) return { ...base, level: "info", summary: "연결된 광고 계정이 없습니다.", lines: [] };
  // 감시가 가장 오래 안 돈 계정부터(멈춘 계정이 상한 밖으로 밀리지 않게).
  const accounts = await db.$queryRaw<Account[]>`
    SELECT id, owner_id, label, status, last_guard_at, last_bizmoney_krw, wcs_key, tracking_check, tracking_basis_at, stats_synced_at FROM ad_accounts
    ORDER BY last_guard_at ASC NULLS FIRST, id LIMIT ${MAX_ACCOUNTS}`;
  // 전환 집계 검증: 계정 수와 무관하게 쿼리 1회, (소유자, 계정) 쌍으로 거른다.
  const verifications = await verificationForAccounts(
    accounts.map((a) => ({ id: a.id, ownerId: a.owner_id, status: a.status, trackingBasisAt: a.tracking_basis_at, statsSyncedAt: a.stats_synced_at })), now, db);
  const yesterday = kstDate(new Date(now.getTime() - 864e5));
  let level = "ok" as CheckResult["level"];
  const raise = (to: CheckResult["level"]) => { if (to === "error" || (to === "warn" && level === "ok")) level = to; };
  const lines: string[] = [];
  for (const a of accounts) {
    const head = `[${a.label.length > 20 ? `${a.label.slice(0, 20)}…` : a.label}]`;
    if (a.status !== "active") { raise("warn"); lines.push(`${head} 계정 상태 ${a.status}`); continue; }
    const guardStale = !a.last_guard_at || now.getTime() - a.last_guard_at.getTime() > GUARD_STALE_MINUTES * 60000;
    if (guardStale) raise("error");
    const biz = a.last_bizmoney_krw;
    if (biz !== null && biz < BIZMONEY_WARN_KRW) raise("warn");
    lines.push(`${head} 지출 감시 ${ago(a.last_guard_at, now)}${guardStale ? " ⛔멈춤" : ""} · 비즈머니 ${biz === null ? "모름" : krw(biz)}`);

    const [s] = await db.$queryRaw<State[]>`
      SELECT
        (SELECT count(*) FILTER (WHERE NOT user_lock) FROM ad_campaigns WHERE ad_account_id = ${a.id})::int AS c_on,
        (SELECT count(*) FROM ad_campaigns WHERE ad_account_id = ${a.id})::int AS c_total,
        (SELECT count(*) FILTER (WHERE NOT user_lock) FROM ad_groups WHERE ad_account_id = ${a.id})::int AS g_on,
        (SELECT count(*) FROM ad_groups WHERE ad_account_id = ${a.id})::int AS g_total,
        (SELECT count(*) FILTER (WHERE NOT user_lock) FROM ad_keywords WHERE ad_account_id = ${a.id})::int AS k_on,
        (SELECT count(*) FROM ad_keywords WHERE ad_account_id = ${a.id})::int AS k_total,
        (SELECT count(*) FILTER (WHERE NOT user_lock) FROM ad_creatives WHERE ad_account_id = ${a.id})::int AS r_on,
        (SELECT count(*) FROM ad_creatives WHERE ad_account_id = ${a.id})::int AS r_total,
        (SELECT count(*) FROM ad_groups g WHERE g.ad_account_id = ${a.id} AND EXISTS (
          SELECT 1 FROM ad_extensions e WHERE e.ad_account_id = g.ad_account_id AND e.parent_naver_id = g.naver_id AND e.status = 'created'))::int AS g_ext,
        EXISTS (
          SELECT 1 FROM ad_campaigns c JOIN ad_groups g ON g.ad_account_id = c.ad_account_id AND g.parent_naver_id = c.naver_id
          WHERE c.ad_account_id = ${a.id} AND NOT c.user_lock AND NOT g.user_lock
            AND EXISTS (SELECT 1 FROM ad_keywords k WHERE k.ad_account_id = g.ad_account_id AND k.parent_naver_id = g.naver_id
                          AND NOT k.user_lock AND k.inspect_status IN ('APPROVED', 'ELIGIBLE'))
            AND EXISTS (SELECT 1 FROM ad_creatives r WHERE r.ad_account_id = g.ad_account_id AND r.parent_naver_id = g.naver_id
                          AND NOT r.user_lock AND r.inspect_status IN ('APPROVED', 'ELIGIBLE'))
        ) AS serving`;
    const anyOn = s.c_on + s.g_on + s.k_on + s.r_on > 0;
    lines.push(
      `${head} 켜짐 캠페인 ${s.c_on}/${s.c_total} · 그룹 ${s.g_on}/${s.g_total} · 키워드 ${s.k_on}/${s.k_total} · 소재 ${s.r_on}/${s.r_total} → ` +
        (s.serving ? "노출 가능" : anyOn ? "⚠️일부만 켜짐(노출 경로 없음)" : "모두 꺼짐"),
    );
    if (anyOn && !s.serving) raise("warn");
    // 확장소재(3.6단계): MINTEQ가 만든 것(ad_extensions)만 센다 — 네이버 화면에서 직접 만든 것은 빠진다. 노출 중인데 0이면 안내만(장애 아님).
    if (s.g_total > 0)
      lines.push(`${head} 확장소재 있는 그룹 ${s.g_ext}/${s.g_total}(MINTEQ 등록 기준)${s.serving && s.g_ext === 0 ? " · 추가제목·서브링크를 붙이면 광고가 더 크게 보입니다" : ""}`);

    const [p] = await db.$queryRaw<Perf[]>`
      SELECT count(*)::int AS rows, coalesce(sum(cost_krw),0)::int AS cost, coalesce(sum(clk_cnt),0)::int AS clk,
             coalesce(sum(ccnt),0)::int AS ccnt, coalesce(sum(imp_cnt),0)::int AS imp
      FROM ad_performance_daily WHERE ad_account_id = ${a.id} AND entity_type = 'campaign' AND date = ${yesterday}::date`;
    if (p.rows === 0) {
      // 노출 중인데 어제 성과가 없으면 수집이 빠진 것(0원과 다르다).
      if (s.serving) raise("warn");
      lines.push(`${head} 어제(${yesterday}) 성과 기록 없음${s.serving ? " ⚠️노출 중인데 수집 안 됨" : ""}`);
    } else {
      lines.push(`${head} 어제(${yesterday}) 노출 ${p.imp} · 클릭 ${p.clk} · 지출 ${krw(p.cost)} · 전환 ${p.ccnt}`);
    }
    // 전환 추적: 설치(사이트 HTML) + 검증(네이버 집계, verify.ts). 노출 중인데 신뢰할 수 없으면 주의.
    const tracking = readTrackingCheck(a.tracking_check);
    const verification = verifications.get(a.id) as TrackingVerification;
    const trusted = isTrackingTrusted(tracking, verification, now);
    if (s.serving && !trusted) raise("warn");
    const tText = a.wcs_key ? trackingStatusText(tracking, verification, now) ?? "아직 확인 안 함" : TRACKING_LABEL.not_configured;
    lines.push(`${head} 전환 추적 ${tText}${tracking ? ` (설치 확인 ${ago(new Date(tracking.checkedAt), now)})` : ""} · ${verificationLine(verification)}`);
    if (s.serving && verification.state === "unverified")
      lines.push(`${head} ⚠️노출 중인데 최근 ${TRACKING_VERIFY_WINDOW_DAYS}일 네이버 집계 전환 0 — 미검증(설치 실패라는 뜻은 아님). 전환 추적 설치·검수 상태를 확인하세요`);
    else if (s.serving && verification.state === "unknown")
      lines.push(`${head} ⚠️노출 중인데 전환 집계를 확인할 수 없음 — ${verification.basisAt ? "검증 기준 이후 성과 동기화 기록 없음(성과 수집 크론을 확인하세요)" : "검증 기준 시각 없음(공통키 저장·설치 확인 뒤부터 검증)"}`);
  }
  if (total > accounts.length) { raise("warn"); lines.push(`외 ${total - accounts.length}개 계정은 이번 보고서에서 생략(상한 ${MAX_ACCOUNTS})`); }
  const [alerts] = await db.$queryRaw<{ unsent: number }[]>`
    SELECT count(*)::int AS unsent FROM ad_alerts WHERE sent_at IS NULL AND attempts < ${MAX_ATTEMPTS}`;
  if (alerts.unsent > 0) { raise("warn"); lines.push(`보내지 못한 광고 알림 ${alerts.unsent}건`); }
  const summary = level === "error" ? "지출 감시가 멈췄습니다." : level === "warn" ? "확인할 항목이 있습니다." : "정상";
  return { ...base, level, summary, lines };
}

/** 검증 상태 한 줄(집계 범위 = MINTEQ가 만든 캠페인 합계임을 밝힌다 — 화면 tracking-view.ts와 같은 표현). */
function verificationLine(v: TrackingVerification): string {
  // 성과 수집은 MINTEQ 미러 캠페인만 받는다(sync-stats.ts) — '계정 전체'라고 쓰지 않는다. 페이지·이벤트 검증도 아니다.
  if (v.state === "verified") return `네이버 집계 전환 확인(마지막 ${v.lastConversionDate}, 최근 ${v.windowDays}일·MINTEQ 캠페인 합계)`;
  if (v.state === "unverified") return `네이버 집계 미검증(최근 ${v.windowDays}일 전환 0)`;
  return "네이버 집계 확인 불가";
}
