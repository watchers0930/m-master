// lib/board/item-key.ts — BoardItemKey 형식(설계 §2.2 정본) 만들기·읽기(순수). 구성 id의 소유권은 호출부가 ownerId로 다시 조회한다.
import { ENTITY_ID_RE } from "@/schemas/id";
import { NAVER_ID_RE } from "@/schemas/ads";
import type { ActionType, BoardItemKey, BoardItemKind } from "@/types/board";

export type ParsedKey =
  | { kind: "seo_check"; domainId: string; checkKey: string }
  | { kind: "ads_group_landing"; adAccountId: string; nccAdgroupId: string }
  | { kind: "ga4_setup"; domainId: string }
  | { kind: "conversion_tracking"; adAccountId: string };

const CHECK_KEY_RE = /^[a-z0-9_]{1,60}$/;

export const seoKey = (domainId: string, checkKey: string): BoardItemKey => `seo_check:${domainId}:${checkKey}`;
export const groupKey = (adAccountId: string, nccAdgroupId: string): BoardItemKey => `ads_group_landing:${adAccountId}:${nccAdgroupId}`;
export const ga4Key = (domainId: string): BoardItemKey => `ga4_setup:${domainId}`;
export const trackingKey = (adAccountId: string): BoardItemKey => `conversion_tracking:${adAccountId}`;

/** 형식이 틀리면 null(호출부는 404 — 위조 키와 없는 대상을 구분해 알려 주지 않는다). */
export function parseItemKey(key: string): ParsedKey | null {
  const [kind, a, b, ...rest] = key.split(":");
  if (rest.length) return null;
  if (kind === "seo_check" && a && b && ENTITY_ID_RE.test(a) && CHECK_KEY_RE.test(b)) return { kind, domainId: a, checkKey: b };
  if (kind === "ads_group_landing" && a && b && ENTITY_ID_RE.test(a) && NAVER_ID_RE.test(b)) return { kind, adAccountId: a, nccAdgroupId: b };
  if (kind === "ga4_setup" && a && b === undefined && ENTITY_ID_RE.test(a)) return { kind, domainId: a };
  if (kind === "conversion_tracking" && a && b === undefined && ENTITY_ID_RE.test(a)) return { kind, adAccountId: a };
  return null;
}

/** 종류별로 허용된 실행(설계 §2.2 매핑표). 그 밖은 수동 안내뿐이다. */
export const ALLOWED_ACTIONS: Readonly<Record<BoardItemKind, readonly ActionType[]>> = {
  seo_check: ["seo_reaudit"],
  ads_group_landing: ["ads_extend_group", "ads_extensions"],
  ga4_setup: [],
  conversion_tracking: [],
};
