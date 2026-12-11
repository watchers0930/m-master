// app/api/ads/groups/[id]/extensions/images/route.ts — 이미지 확장소재 등록(POST). 등록 클릭 = 대장 승인. 네이버 쓰기 1회(원장 경유).
// 인증: adsRoute(세션+Origin+ADS_OWNER_IDS). 본문 검사: schemas/ads-image-draft.ts(형태) → lib/ads/extensions/image-apply.ts(640·PNG·5MB·이름·주소).
// 호출부: hooks/useRegisterImageExtension.ts.
import { adsRoute } from "@/lib/ads/http";
import { applyImageExtension } from "@/lib/ads/extensions/image-apply";
import { jsonOk, parseBody, readJsonBody } from "@/lib/visibility/http";
import { adImageRegisterSchema } from "@/schemas/ads-image-draft";

export const maxDuration = 120; // 링크 생존 확인 + 네이버 업로드·생성 1회

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
  return adsRoute(request, async (ownerId) => jsonOk(await applyImageExtension(ownerId, (await context.params).id, parseBody(adImageRegisterSchema, await readJsonBody(request)))));
}
