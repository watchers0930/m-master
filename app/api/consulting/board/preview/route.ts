// app/api/consulting/board/preview/route.ts — 실행 미리보기(GET, 설계 §3.2). 정확한 대상·변경·비용·previewHash를 서버가 계산한다.
// 외부 쓰기·유료 호출 없음. 확장소재는 승인할 내용(extensions, 등록 본문과 같은 JSON)이 있어야 해시를 만든다.
// 호출부: app/(dashboard)/consulting/board/api.ts getPreview.
import { authenticated, jsonOk, parseBody, queryParams, VisibilityError } from "@/lib/visibility/http";
import { toAdsHttpError } from "@/lib/ads/http";
import { boardPreviewQuerySchema } from "@/schemas/board";
import { adsExtensionApplySchema } from "@/schemas/ads-extension";
import { preparePreview } from "@/lib/board/prepare";

export const dynamic = "force-dynamic";

function extensionsOf(raw: string | undefined) {
  if (raw === undefined) return undefined;
  let json: unknown;
  try { json = JSON.parse(raw); } catch { throw new VisibilityError("bad_request", "확장소재 내용 형식이 올바르지 않습니다.", 400); }
  return parseBody(adsExtensionApplySchema, json);
}

export async function GET(request: Request) {
  return authenticated(async (ownerId) => {
    const q = parseBody(boardPreviewQuerySchema, queryParams(request));
    try {
      return jsonOk((await preparePreview(ownerId, q.itemKey, q.actionType, extensionsOf(q.extensions))).preview);
    } catch (error) {
      throw toAdsHttpError(error);
    }
  }, request);
}
