// lib/ads/tracking/service.ts — 전환 추적 설정 저장·설치 확인(화면 버튼·매일 크론) (4.5단계).
// - 모든 진입점은 허용목록(assertAdsOwner) + ownerId 범위(loadOwnedAccount) — 남의 계정은 404.
// - 설치 확인은 비즈채널 랜딩 URL(네이버 채널 GET 1회)을 같은 호스트 안에서만 읽는다(extensions/pages.ts getText 재사용).
// - 공통키를 바꾸면 이전 확인 결과는 지운다(다른 키로 확인한 결과를 새 키의 '설치됨'으로 보이지 않게).
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { AdAccountDTO } from "@/types/ads";
import { assertAdsOwner } from "../access";
import { accountDTO, loadOwnedAccount, withAccountClient, type AdsDeps } from "../account-core";
import { getText } from "../extensions/pages";
import { hostOf } from "../extensions/rules";
import { readLandingUrl } from "../landing";
import { classifyTrackingHtml, type TrackingCheck } from "./check";

const MAX_HTML = 2_000_000;
const CRON_LIMIT = 50;
export type TrackingDeps = AdsDeps & { fetchPage?: typeof fetch; now?: Date };

export async function saveTrackingSettings(ownerId: string, accountId: string, input: { wcsKey: string | null; conversionTypes: string[] }): Promise<AdAccountDTO> {
  assertAdsOwner(ownerId);
  const row = await loadOwnedAccount(ownerId, accountId);
  const keyChanged = (row.wcsKey ?? null) !== input.wcsKey;
  await prisma.adAccount.update({
    where: { id: row.id },
    data: {
      wcsKey: input.wcsKey,
      conversionTypes: input.conversionTypes,
      ...(keyChanged ? { trackingCheck: Prisma.DbNull } : {}),
    },
  });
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
      const html = host ? await getText(url, host, deps.fetchPage ?? fetch, MAX_HTML) : null;
      result = html === null
        ? { status: "unreachable", checkedAt, url, foundKeys: [] }
        : { ...classifyTrackingHtml(html, row.wcsKey), checkedAt, url };
    } catch {
      result = { status: "unreachable", checkedAt, url, foundKeys: [] };
    }
  }
  // 확인 도중 공통키가 바뀌었으면 옛 키로 본 결과를 쓰지 않는다(조건부 갱신).
  await prisma.adAccount.updateMany({ where: { id: row.id, wcsKey: row.wcsKey }, data: { trackingCheck: result } });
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
  const rows = await prisma.adAccount.findMany({ where: { status: "active", wcsKey: { not: null } }, orderBy: { updatedAt: "asc" }, take: CRON_LIMIT });
  const counts: Record<string, number> = {};
  for (const row of rows) {
    const r = await checkRow(row, deps);
    counts[r.status] = (counts[r.status] ?? 0) + 1;
  }
  return { checked: rows.length, counts };
}
