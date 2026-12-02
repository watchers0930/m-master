// lib/ads/keywords.ts — 네이버 키워드 도구 리서치(제안 Task 7·8의 입력 통계).
// - researchKeywords: 씨앗을 정제해 5개씩 GET /keywordstool?hintKeywords=a,b,…&showDetail=1(배치는 순차, 재시도는 클라이언트 몫).
//   응답은 zod로 검증한다. { keywordList: [...] }와 최상위 배열 둘 다 받고, 빈 배열이면 빈 결과다.
//   그 밖({}·null·빈 본문·목록 아닌 값)은 빈 결과가 아니라 ads_unexpected_response(502)다.
//   배치 하나라도 실패하면 그 NaverAdsError를 그대로 전파한다(부분 결과를 돌려주지 않는다 — 조용히 누락된 통계로 제안하지 않게).
//   결과: 정규화 키워드로 중복 제거(먼저 본 것 유지) → 공백뿐·특수문자 키워드 제외(네이버 3906) → [relevantTo가 있으면] 수동 씨앗과
//   관련 없는 키워드 제외(keyword-text.ts relevanceTier 0 — 검색량보다 관련도가 먼저) → 관련도 단계(씨앗 통째 포함 > 토큰 공유 > 한글 2글자) 내림차순
//   → 단계 안에서 (pcQc+mobileQc) 내림차순("< 10"은 0으로 계산) → 키워드 코드단위 오름차순 → 상위 200.
//   relevantTo가 없으면(도메인 풀 씨앗) 관련도 필터·단계 없이 이전과 같다.
// - collectSeeds: 유효한 수동 씨앗이 1개라도 있으면 수동 씨앗만(권위 — 2026-11-11 실운영 제안이 SEO 풀의 'AI'로 빗나간 사고).
//   수동 씨앗이 없을 때만 도메인 풀: SEO 키워드(seo_keywords, 검색량 내림차순) > 최신 '완료' 컨설팅 리포트의 전략 입력 키워드, 정제·중복 제거 후 최대 25개.
//   모든 조회는 ownerId AND domainId로 범위를 건다(다른 소유자의 도메인 id면 저장 출처에서 0건). 수동 씨앗은 호출자 본인의 입력이라 그대로 쓴다.
//   전략 키워드: consultingStrategySchema(strategyJson)에는 키워드 필드가 없다. 전략은 리포트에 고정된 입력 스냅샷의
//   structuredMetrics.keywords(v2 이상)로 생성되므로 그 keyword를 쓴다. v1 스냅샷·형태 불일치면 전략 출처는 0건.
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { NaverAdsClient } from "@/lib/external/naver-searchad";
import { naverKeywordToolSchema, type NaverKeywordRow } from "@/schemas/ads";
import { unexpectedNaverResponse } from "./http";
import { collapseKeyword as collapse, isValidKeywordPhrase, keywordDedupeKey as dedupeKey, relevanceTier, sanitizeSeeds } from "./keyword-text";
export { sanitizeSeeds };

export type KeywordStat = {
  keyword: string;
  pcQc: number | null;
  mobileQc: number | null;
  lt10: boolean;
  compIdx: "낮음" | "중간" | "높음" | null;
  pcCtr: number | null;
  mobileCtr: number | null;
  plAvgDepth: number | null;
};

export const MAX_SEEDS = 25;
const HINTS_PER_CALL = 5; // 명세: hintKeywords는 쉼표 구분 최대 5개
const MAX_RESULTS = 200;
const SEO_SEED_TAKE = 50;
const LT10_RE = /^<\s*10$/;
const COMP_IDX: Readonly<Record<string, KeywordStat["compIdx"]>> = {
  낮음: "낮음", 중간: "중간", 높음: "높음", low: "낮음", mid: "중간", middle: "중간", medium: "중간", high: "높음",
};


// 수치(명세는 모두 string 선언): 유한한 음이 아닌 숫자, 또는 trim 후 /^\d+(\.\d+)?$/인 정규 숫자 문자열 → 숫자.
// 조회수의 "< 10"(공백 무관)은 null + lt10. 그 밖(음수·NaN·Infinity로 변환되는 긴 숫자열·"1,200"·"1e3"·"abc")은 null — 조용히 0으로 만들지 않는다.
const NUMERIC_RE = /^\d+(?:\.\d+)?$/;
function metric(value: NaverKeywordRow["plAvgDepth"]): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!NUMERIC_RE.test(text)) return null;
  const n = Number(text); // 숫자 경로와 같은 기준: 정규식을 통과해도 아주 긴 숫자열은 Infinity가 된다
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function count(value: NaverKeywordRow["monthlyPcQcCnt"]): { value: number | null; lt10: boolean } {
  const lt10 = typeof value === "string" && LT10_RE.test(value.trim());
  return { value: lt10 ? null : metric(value), lt10 };
}

function toStat(row: NaverKeywordRow): KeywordStat | null {
  const keyword = collapse(row.relKeyword);
  if (!isValidKeywordPhrase(keyword)) return null;
  const pc = count(row.monthlyPcQcCnt), mobile = count(row.monthlyMobileQcCnt);
  return {
    keyword,
    pcQc: pc.value,
    mobileQc: mobile.value,
    lt10: pc.lt10 || mobile.lt10,
    compIdx: typeof row.compIdx === "string" ? (COMP_IDX[row.compIdx.trim().toLowerCase()] ?? null) : null,
    pcCtr: metric(row.monthlyAvePcCtr),
    mobileCtr: metric(row.monthlyAveMobileCtr),
    plAvgDepth: metric(row.plAvgDepth),
  };
}

const volume = (k: KeywordStat) => (k.pcQc ?? 0) + (k.mobileQc ?? 0);
const byVolume = (a: KeywordStat, b: KeywordStat) =>
  volume(b) - volume(a) || (a.keyword < b.keyword ? -1 : a.keyword > b.keyword ? 1 : 0);

export type ResearchOptions = { /** 수동 씨앗 원문 — 있으면 이 씨앗과 관련 있는 키워드만 남긴다(순위·상한 전에) */ relevantTo?: readonly unknown[] };

export async function researchKeywords(client: NaverAdsClient, seeds: readonly string[], options: ResearchOptions = {}): Promise<KeywordStat[]> {
  const hints = sanitizeSeeds(seeds).slice(0, MAX_SEEDS);
  const tierOf = options.relevantTo ? relevanceTier(options.relevantTo) : () => 1;
  const stats: { stat: KeywordStat; tier: number }[] = [];
  for (const stat of await fetchStats(client, hints)) {
    const tier = tierOf(stat.keyword);
    if (tier > 0) stats.push({ stat, tier });
  }
  return stats.sort((a, b) => b.tier - a.tier || byVolume(a.stat, b.stat)).slice(0, MAX_RESULTS).map((s) => s.stat);
}

/** 힌트를 5개씩 순차 조회해 검증·정제한 통계(정규화 키워드로 중복 제거, 먼저 본 것 유지). 배치 하나라도 실패하면 그대로 던진다. */
async function fetchStats(client: Pick<NaverAdsClient, "get">, hints: readonly string[]): Promise<KeywordStat[]> {
  const seen = new Set<string>();
  const stats: KeywordStat[] = [];
  for (let i = 0; i < hints.length; i += HINTS_PER_CALL) {
    const batch = hints.slice(i, i + HINTS_PER_CALL);
    const parsed = naverKeywordToolSchema.safeParse(await client.get("/keywordstool", { hintKeywords: batch.join(","), showDetail: 1 }));
    if (!parsed.success) throw unexpectedNaverResponse();
    for (const row of parsed.data) {
      const stat = toStat(row);
      if (!stat || seen.has(dedupeKey(stat.keyword))) continue;
      seen.add(dedupeKey(stat.keyword));
      stats.push(stat);
    }
  }
  return stats;
}

/**
 * 요청한 키워드 자체의 통계만 돌려준다(SEO 네이버 검색량 — lib/seo/naver-volume.ts). 키 = keywordDedupeKey(띄어쓰기·대소문자 무시).
 * researchKeywords와 달리 연관 키워드·상위 200 자르기가 없다 — 검색량이 작은 요청 키워드가 잘려 나가지 않게.
 * 도구가 돌려주지 않은 키워드는 결과에 없다(실패가 아니라 '데이터 없음').
 */
export async function lookupKeywordStats(client: Pick<NaverAdsClient, "get">, keywords: readonly string[]): Promise<Map<string, KeywordStat>> {
  const hints = sanitizeSeeds(keywords).slice(0, MAX_SEEDS);
  const wanted = new Set(hints.map(dedupeKey));
  const found = new Map<string, KeywordStat>();
  for (const stat of await fetchStats(client, hints)) {
    const key = dedupeKey(stat.keyword);
    if (wanted.has(key)) found.set(key, stat);
  }
  return found;
}

const strategyKeywordsSchema = z.array(z.object({ keyword: z.string() })).max(SEO_SEED_TAKE);

async function seoSeeds(ownerId: string, domainId: string): Promise<string[]> {
  const rows = await prisma.seoKeyword.findMany({
    // 구글 행만 — 네이버 검색량 행(engine=naver)은 수치 규모가 달라 섞으면 씨앗 순서가 조용히 바뀐다(지출로 이어지는 경로).
    where: { domainId, engine: "google", domain: { ownerId } },
    select: { keyword: true },
    orderBy: [{ searchVolume: { sort: "desc", nulls: "last" } }, { id: "asc" }],
    take: SEO_SEED_TAKE,
  });
  return rows.map((r) => r.keyword);
}

async function strategySeeds(ownerId: string, domainId: string): Promise<string[]> {
  // 스냅샷 전체(증거 최대 1만 건)를 읽지 않고 키워드 배열(스키마상 최대 50)만 꺼낸다. 리포트·도메인 소유자를 모두 확인한다.
  const rows = await prisma.$queryRaw<{ keywords: unknown }[]>(Prisma.sql`
    SELECT r.input_snapshot #> '{structuredMetrics,keywords}' AS keywords
    FROM consulting_reports r JOIN domains d ON d.id = r.domain_id
    WHERE r.owner_id = ${ownerId} AND d.owner_id = ${ownerId} AND r.domain_id = ${domainId} AND r.status = 'completed'
    ORDER BY r.created_at DESC, r.id DESC
    LIMIT 1`);
  const parsed = strategyKeywordsSchema.safeParse(rows[0]?.keywords);
  return parsed.success ? parsed.data.map((k) => k.keyword) : [];
}

/** 수동 씨앗 정제(최대 25개). 결과가 1개 이상이면 그 제안의 씨앗은 이것뿐이다. */
export const manualSeeds = (manual: readonly unknown[]): string[] => sanitizeSeeds(manual.slice(0, 200)).slice(0, MAX_SEEDS);

/** 제안 씨앗: 유효한 수동 씨앗이 있으면 그것만(도메인 출처는 조회하지 않는다). 없으면 SEO > 최신 완료 컨설팅 전략,
 *  정제·중복 제거 후 최대 25개. 앞 출처로 다 차면 뒤 출처는 조회하지 않는다. */
export async function collectSeeds(ownerId: string, domainId: string, manual: readonly unknown[]): Promise<string[]> {
  const typed = manualSeeds(manual);
  if (typed.length > 0) return typed;
  let seeds = sanitizeSeeds(await seoSeeds(ownerId, domainId)).slice(0, MAX_SEEDS);
  if (seeds.length < MAX_SEEDS) seeds = sanitizeSeeds([...seeds, ...(await strategySeeds(ownerId, domainId))]).slice(0, MAX_SEEDS);
  return seeds;
}
