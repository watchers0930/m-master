// schemas/ads.ts — 광고 API 입력 검증(라우트·lib 공용, zod strict) + 네이버 응답 형태(성공 본문도 반드시 parse).
// - 입력: 고객ID는 앞자리 0 없는 십진수(정수 안전 범위), 키는 공백 없는 ASCII 인쇄문자 16~256자(헤더 안전), 라벨 1~50자·제어문자 금지.
// - 오류 메시지는 고정 문구다(입력값을 되돌려 싣지 않는다).
import { z } from "zod";
import { entityId } from "@/schemas/id";
import { CONVERSION_CODES, MAX_CONVERSION_TYPES, WCS_KEY_RE } from "@/lib/ads/tracking/spec";

export const NAVER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/; // nccCampaignId·sharedBudgetId·nccBusinessChannelId — URL 경로에 그대로 들어간다
const PRINTABLE_ASCII = /^[\x21-\x7e]+$/;
const NO_CONTROL = /^[^\p{Cc}]*$/u;

const adsKey = z.string().min(16, "키 길이를 확인하세요.").max(256, "키 길이를 확인하세요.").regex(PRINTABLE_ASCII, "키에는 공백 없는 영문·숫자·기호만 쓸 수 있습니다.");

export const adsCustomerIdSchema = z.string().regex(/^[1-9][0-9]{0,14}$/, "고객 ID는 숫자만 입력하세요.");
export const adsAccountIdSchema = entityId;
export const adsChannelIdSchema = z.string().regex(NAVER_ID_RE, "비즈채널 ID 형식이 올바르지 않습니다.");

export const adsConnectSchema = z.strictObject({
  customerId: adsCustomerIdSchema,
  apiKey: adsKey,
  secretKey: adsKey,
  label: z.string().trim().min(1, "라벨을 입력하세요.").max(50, "라벨은 50자 이하입니다.").regex(NO_CONTROL, "라벨에 제어문자를 쓸 수 없습니다."),
});
export type AdsConnectInput = z.infer<typeof adsConnectSchema>;

export const adsReplaceKeysSchema = z.strictObject({ action: z.literal("replace_keys"), apiKey: adsKey, secretKey: adsKey });
export const adsSelectChannelSchema = z.strictObject({ action: z.literal("select_channel"), channelId: adsChannelIdSchema });
// 4.5단계 전환 추적: 공통키(비우면 null)·측정할 전환 유형(공식 코드만, 최대 10개·중복 없음) / 설치 확인 실행
export const adsSetTrackingSchema = z.strictObject({
  action: z.literal("set_tracking"),
  wcsKey: z.string().trim().regex(WCS_KEY_RE, "공통키 형식이 올바르지 않습니다(s_로 시작).").nullable(),
  conversionTypes: z.array(z.enum(CONVERSION_CODES as [string, ...string[]])).max(MAX_CONVERSION_TYPES, `전환 유형은 최대 ${MAX_CONVERSION_TYPES}개입니다.`)
    .refine((v) => new Set(v).size === v.length, "전환 유형이 중복됐습니다."),
});
export const adsCheckTrackingSchema = z.strictObject({ action: z.literal("check_tracking") });
export const adsAccountPatchSchema = z.discriminatedUnion("action", [adsReplaceKeysSchema, adsSelectChannelSchema, adsSetTrackingSchema, adsCheckTrackingSchema]);
export type AdsReplaceKeysInput = Pick<z.infer<typeof adsReplaceKeysSchema>, "apiKey" | "secretKey">;

// ── 네이버 응답 형태(명세 naver/searchad-apidoc ncc). 필요한 필드만 엄격히, 나머지는 버린다 ──
const naverId = z.string().regex(NAVER_ID_RE);
const optText = z.string().nullable().optional();

// status: ELIGIBLE|PAUSED|DELETED(명세). DELETED는 userLock과 무관하게 노출·과금 없음
// editTm: 최근 수정 시각(명세 Campaign.editTm, RFC 3339). 빈 /stats 판정(spend.ts)에만 쓴다 — 형태가 달라도 목록 전체를 깨지 않게 null(=모름)로 받는다.
export const naverCampaignListSchema = z.array(z.object({ nccCampaignId: naverId, userLock: z.boolean(), status: optText, editTm: optText.catch(null) }));
// 목록은 다른 공유예산(형태가 다를 수 있음)도 섞여 있다 → 고르는 데 필요한 필드만. 고른 것은 단건 재조회 + verifyStored로 엄격 검증.
export const naverSharedBudgetListSchema = z.array(z.object({ sharedBudgetId: naverId, name: optText, status: optText }));
export const naverSharedBudgetCreatedSchema = z.object({ sharedBudgetId: naverId });
export const naverChannelSchema = z.object({
  nccBusinessChannelId: naverId,
  channelTp: z.string(),
  name: optText,
  channelKey: optText,
  pcInspectStatus: optText,
  mobileInspectStatus: optText,
  status: optText,
});
export const naverChannelListSchema = z.array(naverChannelSchema);
export type NaverChannel = z.infer<typeof naverChannelSchema>;

// GET /keywordstool 응답. 공식 명세의 200 스키마는 "keywordList"라는 제목의 배열이라 감싼 형태인지 최상위 배열인지 모호하다
// (컨트롤러 판정) → { keywordList: RelKwdStat[] }와 최상위 RelKwdStat[] 둘 다 받는다. 그 밖({}·null·빈 본문·목록 아닌 값)은 응답 오류.
// 수치는 숫자 또는 "< 10" 같은 문자열 → 해석은 lib/ads/keywords.ts.
const kwMetric = z.union([z.number(), z.string(), z.null()]).optional();
const naverKeywordRowSchema = z.object({
  relKeyword: z.string(),
  monthlyPcQcCnt: kwMetric,
  monthlyMobileQcCnt: kwMetric,
  monthlyAvePcCtr: kwMetric,
  monthlyAveMobileCtr: kwMetric,
  plAvgDepth: kwMetric,
  compIdx: kwMetric,
});
export const naverKeywordToolSchema = z
  .union([z.object({ keywordList: z.array(naverKeywordRowSchema) }), z.array(naverKeywordRowSchema)])
  .transform((body) => (Array.isArray(body) ? body : body.keywordList));
export type NaverKeywordRow = z.infer<typeof naverKeywordRowSchema>;

// ── 적용·켜기/끄기(Task 9) ──
// 켜기·끄기 입력. 경합 CAS는 미러 lockVersion으로 한다(updatedAt은 동기화 쓰기마다 바뀌어 거짓 충돌을 낸다 — 계획 brief와 다른 점).
export const ADS_LOCK_ENTITY_TYPES = ["campaign", "adgroup", "keyword", "ad"] as const;
export const adsLockEntityTypeSchema = z.enum(ADS_LOCK_ENTITY_TYPES);
export const adsLockSchema = z.strictObject({
  locked: z.boolean(),
  expected_lock_version: z.number().int().min(0).max(2_147_483_647),
});
export type AdsLockInput = z.infer<typeof adsLockSchema>;

// 네이버 엔티티 응답(명세 Campaign·Adgroup·AdKeyword·Ad). 식별·대조에 필요한 필드만 엄격히. 상한 값은 verifyStored가 따로 parse한다.
export const naverCampaignSchema = z.object({ nccCampaignId: naverId, name: z.string(), userLock: z.boolean(), status: optText });
export const naverAdgroupSchema = z.object({ nccAdgroupId: naverId, nccCampaignId: naverId, name: z.string(), userLock: z.boolean(), status: optText });
export const naverKeywordSchema = z.object({
  nccKeywordId: naverId, nccAdgroupId: naverId, keyword: z.string(), userLock: z.boolean(), inspectStatus: optText, status: optText,
});
// ⚠️ 소재 본문(ad)의 응답 형태는 명세가 "string(json-schema form)"으로만 적는다. 객체로 오면 대조에 쓰고, 아니면 null(대조 불가).
// pc·mobile.final은 도착 주소 대조용(12-16 codex HIGH — 같은 문구·다른 도착 주소의 소재를 채택하지 않게). 없으면 대조 불가로 본다.
const adFinal = z.object({ final: z.string() }).optional().catch(undefined);
const naverAdBody = z.object({ headline: z.string(), description: z.string(), pc: adFinal, mobile: adFinal }).nullable().catch(null);
export const naverAdSchema = z.object({
  nccAdId: naverId, nccAdgroupId: naverId, type: z.string(), userLock: z.boolean(), inspectStatus: optText, status: optText, ad: naverAdBody.optional(),
});
export const naverKeywordCreatedSchema = z.array(naverKeywordSchema).length(1);
// GET /ncc/managedKeyword?keywords=a,b — 명세(ncc-heroes-ncc.json) ManagedKeyword.isSellProhibit = "Whether a sell prohibited keyword."
// isRestricted(노출 제한)는 쓰지 않는다 — 실제와 다르게 온다는 보고(searchad-apidoc #1309). managedKeyword가 없거나 null이면 '모름'(판매 금지 아님으로 본다).
export const naverManagedKeywordListSchema = z.array(z.object({
  keyword: z.string(),
  managedKeyword: z.object({ isSellProhibit: z.boolean() }).nullable().optional(),
}));
// GET /stats 응답. 금액은 유한한 0 이상 숫자만(문자열·음수·누락은 형식 오류 → '모름').
export const naverStatsSchema = z.object({ data: z.array(z.object({ id: naverId, salesAmt: z.number().finite().nonnegative() })) });

// ── 감시·동기화(Task 11) ──
// GET /billing/bizmoney. ⚠️ ncc 명세 밖(설계서: ncc-heroes-billing.json) — 필드 bizmoney(원)만 엄격히 본다(Task 13 실측으로 좁힌다).
export const naverBizmoneySchema = z.object({ bizmoney: z.number().finite().nonnegative() });
// GET /stats(성과 수집). 횟수는 0 이상 정수, 금액은 0 이상 유한수(VAT 별도), 평균순위는 없을 수 있다. 형식이 다르면 그 묶음을 버린다.
const count = z.number().int().nonnegative();
export const naverStatsDetailSchema = z.object({
  data: z.array(z.object({
    id: naverId, impCnt: count, clkCnt: count, salesAmt: z.number().finite().nonnegative(), ccnt: count,
    avgRnk: z.number().finite().nonnegative().nullable().optional(),
  })),
});
// GET /ncc/keywords?ids=…, /ncc/ads?ids=… (명세: 배열)
export const naverKeywordListSchema = z.array(naverKeywordSchema);
export const naverAdListSchema = z.array(naverAdSchema);

// ── 순위별 예상 입찰가(B4) ── POST /estimate/average-position-bid/keyword 응답(공식 naver/searchad-apidoc java-sample model/estimate).
// 바깥은 { estimate: [...] } 여야 한다(아니면 형식 오류). 항목은 따로 하나씩 parse해 틀린 항목만 버린다(호출 전체를 깨지 않음).
// 입찰가는 양의 정수만(0·음수·소수·문자열은 의미 없는 값으로 보고 버린다).
export const naverPositionBidResponseSchema = z.object({ estimate: z.array(z.unknown()) });
export const naverPositionBidItemSchema = z.object({
  keyword: z.string().min(1),
  position: z.number().int().min(1).max(5),
  bid: z.number().int().positive(),
});
