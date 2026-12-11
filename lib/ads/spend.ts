// lib/ads/spend.ts — 오늘(KST) 계정 광고비 = 계정의 모든 캠페인 /stats salesAmt(VAT 별도) 합계. 켜기(locks.ts)·감시(Task 11)가 같은 함수를 쓴다.
// - fail-closed: 캠페인 목록이 불완전하거나, /stats 응답 본문이 없거나 형태가 다르면 0으로 보지 않고 409 spend_unknown.
// - 통제자 판정(Task 9 concern 3): 형태가 맞는(parse된) **비어 있지 않은** 응답에서 빠진 캠페인은 0원으로 센다 — 네이버는 활동 없는 행을 빼는 것으로 보인다.
//   최종 판정 A1: id를 실은 요청의 유효한 응답이 행 0개(data:[])면 그대로 0원으로 믿지 않는다(12-11 결정 A로 '하나씩 재확인'으로 바꿈, 아래). 같은 id 행이 여럿이면 합산.
//   재검토 N2(빈 응답 교착 해소): 빈 묶음은 그 묶음의 **모든** 캠페인이 같은 실행의 완전한 목록에서 꺼져 있고(isCampaignOff)
//   editTm이 오늘 KST 0시 전(오늘 켜지거나 수정·생성되지 않음 = 오늘 노출·비용이 생길 수 없음)이면 바로 0원. 하나라도 켜짐·오늘 수정·
//   editTm 없음/파싱 불가면 그 캠페인만 하나씩 다시 묻는다(12-11 결정 A, 아래). 감시·대장 켜기·재개가 모두 이 함수를 쓰므로 규칙은 여기 한 곳에만 둔다.
// - 조회 항목은 노출·클릭·비용 3개(SPEND_FIELDS). 12-10 운영 실측 3회: 같은 시각 같은 캠페인을 salesAmt 하나만 물으면 data:[],
//   impCnt·clkCnt를 함께 물으면 행이 왔다(노출 9·31, 비용 0) — 네이버는 '요청한 항목이 전부 0인 행'을 빼는 것으로 보인다(문서 미확인).
//   비용만 물으면 노출은 있고 비용 0원인 켜진 캠페인이 빈 응답 → spend_unknown → 감시 경고가 났다. 비용은 클릭에서만 생기고
//   클릭은 노출에서만 생기므로 노출을 같이 물으면, 노출이 하나라도 있으면 행이 온다. 노출 0이면 여전히 빈 응답.
// - 12-11 대장 결정 A(자정 거짓 경고 — 12-11 00:00 KST 켜진 캠페인 노출 0 → stats_empty, 13:30엔 0원으로 읽힘): 켜진 캠페인이 든 빈 묶음은
//   캠페인 하나씩(id 1개, 쉼표 없음) 다시 묻는다. id 1개 질의는 12-10 운영에서 행이 온 형식이라 형식 오해가 없다 → 그 응답이 비면 노출 0 = 0원.
//   A1의 걱정(쉼표 묶음 형식을 잘못 알아 늘 빈 응답 → 감시가 조용히 꺼짐)은 묶음 빈 응답을 그대로 믿지 않는 것으로 막는다.
//   남는 위험: 네이버 통계가 지연·장애로 비면 그동안 0원으로 본다 — 지출 상한은 공유예산(1층)이 먼저 지킨다(guard.ts 머리말).
// - ⚠️ /stats 여러 id 형식은 미확인이다. NaverAdsQuery는 배열 값이 없어(Task 3) 쉼표로 이은 ids 하나로 보낸다. 형식은 statsQuery 한 곳에만 둔다.
import type { AdAccount } from "@prisma/client";
import type { NaverAdsClient, NaverAdsQuery } from "@/lib/external/naver-searchad";
import { naverStatsSchema } from "@/schemas/ads";
import { isCampaignOff, listAllCampaigns, type CampaignRead } from "./account-core";
import { kstDate, kstDayStart } from "./alerts";
import { AdsHttpError } from "./http";

export const STATS_ID_CHUNK = 50;
/** 오늘 비용 조회 항목 — 비용만 물으면 0원 행이 빠진다(위 주석, 12-10 실측) */
export const SPEND_FIELDS = ["impCnt", "clkCnt", "salesAmt"] as const;

/** 여러 id 질의 값(단일 출처): 쉼표로 잇는다. /stats·/ncc/keywords?ids·/ncc/ads?ids가 같이 쓴다. ⚠️ 형식 Task 13 실측 대상. */
export function idsParam(ids: readonly string[]): string {
  return ids.join(",");
}

/** /stats 질의 형식(단일 출처). ids = 쉼표 구분, fields·timeRange = JSON 문자열(KST 날짜 하루). 성과 수집(sync-stats)은 fields를 넘긴다. */
export function statsQuery(ids: readonly string[], kstDay: string, fields: readonly string[] = SPEND_FIELDS): NaverAdsQuery {
  return { ids: idsParam(ids), fields: JSON.stringify(fields), timeRange: JSON.stringify({ since: kstDay, until: kstDay }) };
}

export const spendUnknown = () =>
  new AdsHttpError("spend_unknown", "오늘 광고비를 확인하지 못했습니다. 상한을 확인할 수 없어 켜지 않았습니다. 잠시 후 다시 시도하세요.", 409);

function unknown(account: Pick<AdAccount, "id">, reason: string): AdsHttpError {
  console.error("[ads] today spend unknown", { accountId: account.id, reason });
  return spendUnknown();
}

/** 오늘 0시 전부터 꺼진 채 바뀌지 않은 캠페인(오늘 비용이 생길 수 없음). editTm 없음·파싱 불가 = 모름 = false. */
function offSinceBeforeToday(c: CampaignRead["campaigns"][number] | undefined, dayStartMs: number): boolean {
  if (!c || !isCampaignOff(c) || typeof c.editTm !== "string") return false;
  const edited = Date.parse(c.editTm);
  return Number.isFinite(edited) && edited < dayStartMs;
}

/** 캠페인 하나만 다시 묻는다(쉼표 없는 id 1개 — 운영 실측 형식). 빈 응답 = 0원, 형태 오류 = 모름. */
async function singleCampaignCost(account: Pick<AdAccount, "id">, client: Pick<NaverAdsClient, "get">, id: string, day: string): Promise<number> {
  const parsed = naverStatsSchema.safeParse(await client.get("/stats", statsQuery([id], day)));
  if (!parsed.success) throw unknown(account, "stats_shape");
  let sum = 0;
  for (const row of parsed.data.data) if (row.id === id) sum += row.salesAmt;
  return sum;
}

export async function todayCostKrw(account: Pick<AdAccount, "id">, client: Pick<NaverAdsClient, "get">, now: Date = new Date()): Promise<number> {
  let read;
  try {
    read = await listAllCampaigns(client);
  } catch (error) {
    if (error instanceof AdsHttpError && error.code === "ads_unexpected_response") throw unknown(account, "campaign_list_shape");
    throw error;
  }
  if (!read.complete) throw unknown(account, "campaign_list_incomplete");
  const ids = read.campaigns.map((c) => c.nccCampaignId);
  const byId = new Map(read.campaigns.map((c) => [c.nccCampaignId, c]));
  const day = kstDate(now);
  const dayStartMs = kstDayStart(now).getTime();
  let total = 0;
  for (let i = 0; i < ids.length; i += STATS_ID_CHUNK) {
    const chunk = ids.slice(i, i + STATS_ID_CHUNK);
    const parsed = naverStatsSchema.safeParse(await client.get("/stats", statsQuery(chunk, day)));
    if (!parsed.success) throw unknown(account, "stats_shape");
    // id를 실어 보냈는데 유효한 응답이 행 0개면 묶음 응답만으로 0원이라 믿지 않는다(ids 형식 오해 대비, A1) — 꺼진 묶음·id 1개는 0원, 아니면 하나씩 재확인
    if (parsed.data.data.length === 0) {
      const lit = chunk.filter((id) => !offSinceBeforeToday(byId.get(id), dayStartMs));
      if (lit.length === 0) continue; // 묶음 전체가 어제 이전부터 꺼짐 → 0원(재검토 N2)
      if (chunk.length === 1) continue; // id 1개 질의의 빈 응답 = 오늘 노출 0 = 0원(12-11 결정 A)
      for (const id of lit) total += await singleCampaignCost(account, client, id, day);
      continue;
    }
    const wanted = new Set(chunk);
    // 같은 캠페인 행이 여럿이면 합산한다(마지막 값만 남기면 과소 계산). 요청하지 않은 id 행은 무시한다.
    // ⚠️ 비어 있지 않은 유효 응답에 없는 캠페인 = 활동 없음 = 0원(Task 13 실측 대상)
    for (const row of parsed.data.data) if (wanted.has(row.id)) total += row.salesAmt;
  }
  return total;
}
