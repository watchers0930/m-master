// lib/seo/adapters/naver-volume.ts — 네이버 검색량(검색광고 키워드 도구) ↔ SEO 지표 변환. 외부 호출·DB 없음(실행은 lib/seo/naver-volume.ts).
import type { KeywordStat } from "@/lib/ads/keywords";
import { collapseKeyword, keywordDedupeKey, sanitizeSeeds } from "@/lib/ads/keyword-text";
import { checkpointSchema, type Metric } from "./types";

/** 진단 한 번에 조회하는 키워드 수 상한 = 키워드 도구 5회 호출(힌트 5개씩). 네이버 행도 플랜 키워드 한도에 들어가므로 작게 잡는다. */
export const NAVER_VOLUME_CAP = 25;
export const NAVER_VOLUME_PERIOD = "최근 1개월(PC+모바일)";
/** 발견 뒤 예약하는 작업의 키. 예전(v3.7.3 이전) 진단이 처음부터 넣던 건너뜀 행('-')과 겹치지 않게 다르게 둔다. */
export const NAVER_VOLUME_ITEM = "discovered";

/** 키워드 도구가 받는 형태(띄어쓰기 없음)로 맞춘 대조 키. 도구에 보낼 수 없는 문구(특수문자·40자 초과)는 null. */
const lookupKey = (keyword: string) => {
  const hint = sanitizeSeeds([keyword])[0];
  return hint ? keywordDedupeKey(hint) : null;
};

/** 조회 대상: 주제(씨앗) 키워드 먼저, 이어서 이번 진단이 발견한 키워드(검색량 순). 띄어쓰기·대소문자만 다른 것은 하나만. */
export function naverVolumeTargets(seeds: readonly string[], discovered: readonly string[]): string[] {
  const seen = new Set<string>(), out: string[] = [];
  for (const raw of [...seeds, ...discovered]) {
    if (out.length >= NAVER_VOLUME_CAP) break;
    const key = typeof raw === "string" ? lookupKey(raw) : null;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(collapseKeyword(raw));
  }
  return out;
}

/**
 * 도구 결과를 요청한 키워드의 지표로 바꾼다. 도구가 돌려주지 않은 키워드는 지표를 만들지 않는다(실패가 아니라 '데이터 없음').
 * 검색수 = PC + 모바일. "10 미만"은 숫자로 만들지 않고 표시(volumeScale)로 남긴다 — 0이나 10으로 지어내지 않는다.
 */
export function naverCheckpoint(targets: readonly string[], stats: ReadonlyMap<string, KeywordStat>) {
  const metrics: Metric[] = [];
  for (const keyword of targets) {
    const key = lookupKey(keyword), stat = key ? stats.get(key) : undefined;
    if (!stat) continue;
    const known = stat.pcQc !== null || stat.mobileQc !== null;
    metrics.push({
      // 네이버 표기에서 띄어쓰기를 뺀 형태로 저장한다 — '근저당 확인'과 '근저당확인'이 진단마다 다른 행으로 늘지 않게(응답에 공백이 있어도).
      keyword: stat.keyword.replace(/ /g, ""),
      engine: "naver",
      searchVolume: known ? Math.round((stat.pcQc ?? 0) + (stat.mobileQc ?? 0)) : null,
      volumeScale: stat.lt10 ? (known ? "한쪽 10 미만 제외" : "10 미만") : null,
      volumePeriod: NAVER_VOLUME_PERIOD,
      competition: null,
      competitionRaw: stat.compIdx,
    });
  }
  return checkpointSchema.parse({ metrics, observations: [] });
}
