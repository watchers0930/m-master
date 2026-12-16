// lib/ads/tracking/service.ts — 전환 추적 설정 저장·설치 확인(화면 버튼·매일 크론) (4.5단계).
// - 모든 진입점은 허용목록(assertAdsOwner) + ownerId 범위(loadOwnedAccount) — 남의 계정은 404.
// - 설치 확인은 비즈채널 랜딩 URL(네이버 채널 GET 1회)을 같은 호스트 안에서만 읽는다(extensions/pages.ts getText 재사용).
// - 공통키를 바꾸면 이전 확인 결과는 지운다(다른 키로 확인한 결과를 새 키의 '설치됨'으로 보이지 않게).
// - 검증 기준 시각(tracking_basis_at, verify.ts): 공통키를 바꾸면 같은 CAS 갱신에서 now. 기준이 없는 계정(설계 §9 D2 — 백필 없음)은
//   설치 확인이 installed를 처음 기록할 때 같은 트랜잭션에서 now로 세운다(D2-보완). 그 전 날짜의 전환은 검증 근거가 아니다.
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { AdAccountDTO } from "@/types/ads";
import { assertAdsOwner } from "../access";
import { accountDTO, loadOwnedAccount, withAccountClient, type AdsDeps } from "../account-core";
import { getText } from "../extensions/pages";
import { safeFetch } from "@/lib/net/safe-fetch";
import { hostOf } from "../extensions/rules";
import { readLandingUrl } from "../landing";
import { AdsHttpError } from "../http";
import { classifyTrackingHtml, type TrackingCheck } from "./check";

const MAX_HTML = 2_000_000;
const CRON_LIMIT = 50;
const CRON_BUDGET_MS = 250_000; // 함수 300초 안에서
const PER_ACCOUNT_WORST_MS = 70_000;
export type TrackingDeps = AdsDeps & { fetchPage?: typeof fetch; now?: Date };

export async function saveTrackingSettings(ownerId: string, accountId: string, input: { wcsKey: string | null; conversionTypes: string[] }): Promise<AdAccountDTO> {
  assertAdsOwner(ownerId);
  const row = await loadOwnedAccount(ownerId, accountId);
  const keyChanged = (row.wcsKey ?? null) !== input.wcsKey;
  // 읽은 키 그대로일 때만 저장한다 — 그사이 다른 저장이 키를 바꿨으면 '키 안 바뀜'으로 잘못 판단해 옛 확인 결과를 남기지 않게(codex 4차 MED).
  const { count } = await prisma.adAccount.updateMany({
    where: { id: row.id, ownerId, wcsKey: row.wcsKey },
    data: {
      wcsKey: input.wcsKey,
      conversionTypes: input.conversionTypes,
      ...(keyChanged ? { trackingCheck: Prisma.DbNull, trackingBasisAt: new Date() } : {}),
    },
  });
  if (count === 0) throw new AdsHttpError("tracking_conflict", "다른 곳에서 공통키가 바뀌었습니다. 새로고침한 뒤 다시 저장하세요.", 409);
  return accountDTO(ownerId, row.id);
}

/** 한 계정 확인 → 결과 저장. 네이버·사이트 오류는 결과(unreachable)로 남기고 던지지 않는다(크론이 다음 계정으로 넘어가게). */
async function checkRow(row: Awaited<ReturnType<typeof loadOwnedAccount>>, deps: TrackingDeps): Promise<TrackingCheck> {
  const checkedAt = (deps.now ?? new Date()).toISOString();
  let result: TrackingCheck;
  if (!row.wcsKey) result = { status: "not_configured", checkedAt, url: null, foundKeys: [] };
  else if (row.status !== "active" || !row.businessChannelId) result = { status: "unreachable", checkedAt, url: null, foundKeys: [] };
  else {
    let url: string | null = null;
    try {
      url = await withAccountClient(row, deps, (client) => readLandingUrl(client, row.businessChannelId as string));
      const host = hostOf(url);
      const html = host ? await getText(url, host, deps.fetchPage ?? (safeFetch as unknown as typeof fetch), MAX_HTML) : null;
      result = html === null
        ? { status: "unreachable", checkedAt, url, foundKeys: [] }
        : { ...classifyTrackingHtml(html, row.wcsKey), checkedAt, url };
    } catch {
      result = { status: "unreachable", checkedAt, url, foundKeys: [] };
    }
  }
  // 확인 도중 공통키·비즈채널이 바뀌었으면 옛 키·옛 사이트로 본 결과를 쓰지 않는다(조건부 갱신, codex 4차 MED).
  const same = { id: row.id, wcsKey: row.wcsKey, businessChannelId: row.businessChannelId };
  const write = prisma.adAccount.updateMany({ where: same, data: { trackingCheck: result } });
  if (result.status !== "installed") await write;
  // 기준 없는 계정의 첫 installed → 기준 = 확인 시각(D2-보완). 기준이 이미 있으면 덮지 않는다(조건 trackingBasisAt: null).
  else await prisma.$transaction([write, prisma.adAccount.updateMany({ where: { ...same, trackingBasisAt: null }, data: { trackingBasisAt: new Date(checkedAt) } })]);
  return result;
}

export async function checkTracking(ownerId: string, accountId: string, deps: TrackingDeps = {}): Promise<AdAccountDTO> {
  assertAdsOwner(ownerId);
  const row = await loadOwnedAccount(ownerId, accountId);
  await checkRow(row, deps);
  return accountDTO(ownerId, row.id);
}

/** 매일 크론: 공통키가 있는 활성 계정(오래 확인 안 한 순)을 차례로 확인. 한 계정 실패가 나머지를 막지 않는다. */
export async function checkAllTracking(deps: TrackingDeps = {}) {
  const deadline = Date.now() + CRON_BUDGET_MS;
  const rows = await prisma.adAccount.findMany({ where: { status: "active", wcsKey: { not: null } }, orderBy: { updatedAt: "asc" }, take: CRON_LIMIT });
  const counts: Record<string, number> = {};
  for (const row of rows) {
    // 계정당 최악 = 네이버 GET + 사이트 요청(리다이렉트 3회 × 5초). 남은 시간이 그보다 적으면 다음 실행으로(오래 안 본 계정부터라 밀리지 않는다).
    if (Date.now() + PER_ACCOUNT_WORST_MS > deadline) { counts.deferred = (counts.deferred ?? 0) + 1; continue; }
    const r = await checkRow(row, deps);
    counts[r.status] = (counts[r.status] ?? 0) + 1;
  }
  return { checked: rows.length, counts };
}
