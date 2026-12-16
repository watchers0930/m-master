// lib/board/prepare.ts — 미리보기 준비(I/O 조립): itemKey 해석 → 허용 동작 확인 → 근거 다시 읽기(context.ts) → 순수 계산(preview.ts).
// GET 미리보기와 POST 실행(서버 재계산)이 같은 함수를 쓴다. 외부 쓰기·유료 호출은 하지 않는다.
import type { ActionType } from "@/types/board";
import type { AdsExtensionApplyInput } from "@/schemas/ads-extension";
import { prisma } from "@/lib/prisma";
import { isAdsOwner } from "@/lib/ads/access";
import { isExecutionEnabled } from "@/lib/ads/execution";
import { reauditPlan } from "@/lib/seo/reaudit-quote";
import { ALLOWED_ACTIONS, parseItemKey } from "./item-key";
import { actionUnavailable, boardNotFound } from "./errors";
import { loadGroupSource, loadSeoSource } from "./context";
import { auditChecks } from "./sources/seo";
import { extendPreview, extensionsPreview, seoPreview, type Built } from "./preview";

export async function preparePreview(ownerId: string, itemKey: string, actionType: ActionType, extensions?: AdsExtensionApplyInput, now: Date = new Date()): Promise<Built> {
  const key = parseItemKey(itemKey);
  if (!key) throw boardNotFound();
  if (key.kind === "seo_check") {
    const src = await loadSeoSource(ownerId, key.domainId); // 남의 도메인은 여기서 404(허용 동작 판정보다 먼저 — 존재를 노출하지 않음)
    if (!ALLOWED_ACTIONS.seo_check.includes(actionType)) throw actionUnavailable("이 항목에서 할 수 없는 실행입니다");
    if (!src.audit) throw boardNotFound();
    const check = auditChecks(src.audit).find((c) => c.key === key.checkKey);
    const plan = reauditPlan(src.domain, { id: src.audit.id, domainId: src.domain.id, scope: src.audit.scope, frozenConfig: src.audit.frozenConfig }, src.alive, now.toISOString().slice(0, 10), { technicalOnly: true });
    return seoPreview(itemKey, src.domain, src.audit, check, plan, src.pending, now);
  }
  if (key.kind === "ads_group_landing") {
    if (!isAdsOwner(ownerId)) throw boardNotFound(); // 광고 기능 허용목록 밖은 존재 자체를 숨긴다(lib/ads/access.ts)
    const src = await loadGroupSource(ownerId, key.adAccountId, key.nccAdgroupId);
    if (actionType === "ads_extend_group") return extendPreview(itemKey, src, now);
    if (actionType === "ads_extensions") return extensionsPreview(itemKey, src, extensions, isExecutionEnabled(), now);
    throw actionUnavailable("이 항목에서 할 수 없는 실행입니다");
  }
  // ga4_setup·conversion_tracking: 수동 안내뿐 — 그래도 소유 확인 없이 '실행 불가'를 말하지 않는다(존재 비노출).
  if (key.kind === "ga4_setup") {
    if (!(await prisma.domain.findFirst({ where: { id: key.domainId, ownerId }, select: { id: true } }))) throw boardNotFound();
  } else if (!isAdsOwner(ownerId) || !(await prisma.adAccount.findFirst({ where: { id: key.adAccountId, ownerId }, select: { id: true } }))) {
    throw boardNotFound();
  }
  throw actionUnavailable("수동 조치 항목이라 서버가 실행하지 않습니다");
}
