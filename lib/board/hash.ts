// lib/board/hash.ts — 보드 해시(previewHash·evidenceHash). 직렬화는 lib/consulting/hash.ts canonical(키 정렬·Date ISO·비유한 수 거부)을 재사용한다(설계 §9 C3).
// canonical은 배열 원소를 정렬한다(입력 집합용). 보드에서는 순서가 의미 있는 값(서브링크 순서·변경 행 순서)이 있어
// 배열마다 [순번, 값] 쌍으로 감싸 순서를 보존한 뒤 넘긴다. GA4 시각 필드를 지우는 snapshotHash 규칙은 컨설팅 전용이라 쓰지 않는다.
import { createHash } from "node:crypto";
import { canonical } from "@/lib/consulting/hash";

function ordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((v, i) => [i, ordered(v)]);
  if (value && typeof value === "object" && !(value instanceof Date))
    return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => [k, ordered(v)]));
  return value;
}

export function boardHash(value: unknown): string {
  return createHash("sha256").update(canonical(ordered(value))).digest("hex");
}
