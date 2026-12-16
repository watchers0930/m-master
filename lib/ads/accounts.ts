// lib/ads/accounts.ts — 네이버 검색광고 계정 연결·키 교체·비즈채널 선택·조회(설계서 §5.5-1, §5.6-1). 해제는 disconnect.ts.
// - 모든 진입점은 허용목록(assertAdsOwner) + ownerId 범위 조회. 남의 계정 id는 존재하지 않는 것과 같다(404).
// - 연결·교체: 저장 가능 여부(앵커) 확인 → 새 키로 GET /ncc/campaigns 검증 → sealForStorage 봉인 저장. 검증 실패면 아무것도 저장하지 않는다.
//   같은 (소유자, 고객ID)는 한 행(@@unique) — 해제(disabled)된 행도 재연결 시 같은 행을 재활성한다.
// - 불변식(앱 코드 강제, Prisma가 CHECK를 못 표현): status !== 'disabled' ⇒ 두 키 non-null. 키를 지우는 곳은 disconnect.ts 한 곳뿐이다.
// - 새 키 거부(연결·교체)는 400 ads_key_rejected이고 저장 계정 상태를 바꾸지 않는다. 저장 계정 키 무효는 account-core.markInvalidKey.
// - 전환 추적 검증 기준 시각(tracking_basis_at, tracking/verify.ts): 연결·재연결, 키 교체, 비즈채널 변경 때 같은 갱신(CAS) 안에서 now.
import { assertCredentialWritable } from "@/lib/credentials/anchor";
import { sealForStorage } from "@/lib/credentials/seal";
import { NaverAdsClient, NaverAdsError, adCredentialContext } from "@/lib/external/naver-searchad";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  adsChannelIdSchema, adsConnectSchema, adsReplaceKeysSchema, naverChannelListSchema, naverChannelSchema,
  type AdsConnectInput, type AdsReplaceKeysInput, type NaverChannel,
} from "@/schemas/ads";
import type { AdAccountDTO, AdAccountWithChannels, AdChannelDTO } from "@/types/ads";
import { assertAdsOwner } from "./access";
import {
  accountDTO, listAccountDTOs, listCampaigns, loadOwnedAccount, notConnected, withAccountClient, type AdsDeps,
} from "./account-core";
import { AdsHttpError, unexpectedNaverResponse } from "./http";
import { DAILY_CAP_CEILING_KRW } from "./invariants";
import { markCreatesReconciled, reuseSharedBudget } from "./shared-budget";

export { markInvalidKey, type AdsDeps } from "./account-core";
export { disconnectAccount } from "./disconnect";

export const MAX_ACCOUNTS = 20;
export const MAX_CHANNELS = 200;
const APPROVED = new Set(["APPROVED", "ELIGIBLE"]);
const KEY_REJECTED: readonly string[] = ["ads_auth_failed", "ads_forbidden", "ads_not_connected"];

/** 새 키 검증(저장 전). 네이버가 키·고객ID를 거부하면 400 ads_key_rejected. 그 외(장애·한도)는 그대로 던진다. */
async function verifyNewKeys(customerId: string, keys: AdsReplaceKeysInput, deps: AdsDeps): Promise<NaverAdsClient> {
  await assertCredentialWritable(); // 저장 못 할 키는 네이버에 보내지도 않는다(CredentialCryptoError 그대로 전파)
  try {
    const client = new NaverAdsClient({ customerId, apiKey: keys.apiKey, secretKey: keys.secretKey }, deps.transport);
    await listCampaigns(client);
    return client;
  } catch (error) {
    if (error instanceof NaverAdsError && KEY_REJECTED.includes(error.reason))
      throw new AdsHttpError("ads_key_rejected", "네이버가 키를 거부했습니다. 고객 ID·API 키·비밀키를 확인하세요.", 400);
    throw error;
  }
}

async function sealKeys(ownerId: string, customerId: string, keys: AdsReplaceKeysInput) {
  return {
    apiKeyEnc: await sealForStorage(keys.apiKey, adCredentialContext("api_key", ownerId, customerId)),
    secretKeyEnc: await sealForStorage(keys.secretKey, adCredentialContext("secret_key", ownerId, customerId)),
    keyLast4: keys.apiKey.slice(-4), // 키는 16자 이상 ASCII(schemas/ads.ts) — 뒤 4자리만 화면에
  };
}

function toChannelDTO(c: NaverChannel): AdChannelDTO {
  const pc = c.pcInspectStatus ?? null, mobile = c.mobileInspectStatus ?? null;
  return {
    id: c.nccBusinessChannelId, name: c.name ?? null, url: c.channelKey ?? null, pcInspectStatus: pc, mobileInspectStatus: mobile,
    selectable: c.channelTp === "SITE" && c.status !== "DELETED" && APPROVED.has(pc ?? "") && APPROVED.has(mobile ?? ""),
  };
}

async function listSiteChannels(client: NaverAdsClient): Promise<AdChannelDTO[]> {
  const parsed = naverChannelListSchema.safeParse(await client.get("/ncc/channels", { channelTp: "SITE" }));
  if (!parsed.success) throw unexpectedNaverResponse();
  return parsed.data.filter((c) => c.channelTp === "SITE").slice(0, MAX_CHANNELS).map(toChannelDTO);
}

export async function listAccounts(ownerId: string): Promise<AdAccountDTO[]> {
  assertAdsOwner(ownerId);
  return listAccountDTOs(ownerId, MAX_ACCOUNTS);
}

/** 연결: 검증 → 봉인 저장(같은 고객ID면 같은 행 갱신·재활성) → 기존 공유예산 mq-cap 확인(만들지 않음 — 첫 적용이 캠페인과 함께 만든다) → SITE 채널 목록. */
export async function connectAccount(ownerId: string, input: AdsConnectInput, deps: AdsDeps = {}): Promise<AdAccountWithChannels> {
  assertAdsOwner(ownerId);
  const data = adsConnectSchema.parse(input);
  const client = await verifyNewKeys(data.customerId, data, deps);
  const sealed = await sealKeys(ownerId, data.customerId, data);
  // 상한은 코드 상수로 명시한다(DB 기본값 100000에 기대지 않음 — 대장 결정 2026-11-11 하루 1만 원). 재연결(update)도 같은 값으로 덮는다
  const verified = {
    ...sealed, status: "active", disconnectFromStatus: null, lastVerifiedAt: new Date(), trackingBasisAt: new Date(), label: data.label,
    dailyCapKrw: DAILY_CAP_CEILING_KRW, sharedBudgetKrw: DAILY_CAP_CEILING_KRW,
  };
  const row = await prisma.adAccount.upsert({
    where: { ownerId_naverCustomerId: { ownerId, naverCustomerId: data.customerId } },
    create: { ownerId, naverCustomerId: data.customerId, ...verified },
    update: verified,
  });
  const sharedBudgetId = await reuseSharedBudget(client, row); // 없으면 null(핫픽스 2026-11-11: 네이버는 캠페인 없는 공유예산 생성을 거부한다)
  if (sharedBudgetId !== row.sharedBudgetId) await prisma.adAccount.updateMany({ where: { id: row.id, ownerId }, data: { sharedBudgetId } });
  if (sharedBudgetId) await markCreatesReconciled(row, sharedBudgetId); // 검증한 mq-cap으로 대조됨 → 불확실 생성 해소
  return { account: await accountDTO(ownerId, row.id), channels: await listSiteChannels(client) };
}

/** 키 교체(spec §5.6-1): 새 키가 검증 GET을 통과한 경우에만 바꾼다. 무효 키 상태에서 복구하는 경로이기도 하다. */
export async function replaceKeys(ownerId: string, accountId: string, input: AdsReplaceKeysInput, deps: AdsDeps = {}): Promise<AdAccountDTO> {
  assertAdsOwner(ownerId);
  const keys = adsReplaceKeysSchema.parse({ action: "replace_keys", apiKey: input.apiKey, secretKey: input.secretKey });
  const row = await loadOwnedAccount(ownerId, accountId);
  if (row.status === "disabled") throw notConnected();
  await verifyNewKeys(row.naverCustomerId, keys, deps);
  const sealed = await sealKeys(row.ownerId, row.naverCustomerId, keys);
  const { count } = await prisma.adAccount.updateMany({
    where: { id: row.id, ownerId, status: { in: ["active", "invalid_key"] } }, // 그 사이 해제됐으면 되살리지 않는다
    data: { ...sealed, status: "active", lastVerifiedAt: new Date(), trackingBasisAt: new Date() },
  });
  if (count === 0) throw notConnected();
  return accountDTO(ownerId, row.id);
}

/** 비즈채널 선택: 선택 시점에 서버가 다시 조회해 SITE이고 PC·모바일 검수가 모두 APPROVED|ELIGIBLE일 때만 저장. */
export async function selectChannel(ownerId: string, accountId: string, channelId: string, deps: AdsDeps = {}): Promise<AdAccountDTO> {
  assertAdsOwner(ownerId);
  const id = adsChannelIdSchema.parse(channelId);
  const row = await loadOwnedAccount(ownerId, accountId);
  if (row.status === "disabled") throw notConnected();
  const channel = await withAccountClient(row, deps, async (client) => {
    const parsed = naverChannelSchema.safeParse(await client.get(`/ncc/channels/${id}`));
    if (!parsed.success) throw unexpectedNaverResponse();
    return toChannelDTO(parsed.data);
  });
  if (channel.id !== id || !channel.selectable)
    throw new AdsHttpError("channel_not_approved", "비즈채널 검수가 끝나지 않았습니다(PC·모바일 모두 승인 필요). 검수 후 다시 선택하세요.", 409, {
      pcInspectStatus: channel.pcInspectStatus, mobileInspectStatus: channel.mobileInspectStatus,
    });
  // 사이트(비즈채널)가 바뀌면 이전 사이트로 본 전환 추적 확인 결과는 지운다(4.5단계, codex 4차 MED).
  const { count } = await prisma.adAccount.updateMany({
    // 읽은 채널 그대로일 때만 — 그사이 다른 요청이 채널을 바꿨으면 '안 바뀜'으로 잘못 보고 옛 결과를 남기지 않게(codex 5차 MED)
    where: { id: row.id, ownerId, status: "active", businessChannelId: row.businessChannelId },
    data: { businessChannelId: id, ...(row.businessChannelId !== id ? { trackingCheck: Prisma.DbNull, trackingBasisAt: new Date() } : {}) },
  });
  if (count === 0) {
    // 같은 채널을 연달아 누른 경우(두 번째 요청이 옛 값으로 조건 불일치)는 이미 원하는 상태라 성공으로 본다(독립 검토 LOW).
    const now = await prisma.adAccount.findFirst({ where: { id: row.id, ownerId }, select: { status: true, businessChannelId: true } });
    if (now?.status === "active" && now.businessChannelId === id) return accountDTO(ownerId, row.id);
    throw notConnected();
  }
  return accountDTO(ownerId, row.id);
}

/** 계정 상세 + SITE 채널 목록(검수 후 다시 선택하는 화면용). 연결 안 됨·무효 키면 네이버를 부르지 않고 채널은 빈 목록. */
export async function getAccount(ownerId: string, accountId: string, deps: AdsDeps = {}): Promise<AdAccountWithChannels> {
  assertAdsOwner(ownerId);
  const row = await loadOwnedAccount(ownerId, accountId);
  const channels = row.status === "active" ? await withAccountClient(row, deps, listSiteChannels) : [];
  return { account: await accountDTO(ownerId, row.id), channels };
}
