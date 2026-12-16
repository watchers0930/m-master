// app/api/consulting/board/actions/route.ts — 실행 기록 조회(GET, 설계 §3.4)·승인 실행(POST, 설계 §3.3).
// POST: 세션 + 같은 출처 증명(requireOrigin). confirm: true·previewHash·멱등키(uuid) 필수. 신규 201, 같은 멱등키 재요청 200.
// 호출부: app/(dashboard)/consulting/board/api.ts executeAction·listActions.
import { authenticated, jsonOk, parseBody, queryParams, readJsonBody } from "@/lib/visibility/http";
import { toAdsHttpError } from "@/lib/ads/http";
import { boardActionListSchema, boardActionSchema } from "@/schemas/board";
import { executeBoardAction } from "@/lib/board/execute";
import { listActionRecords } from "@/lib/board/records";

export const dynamic = "force-dynamic";
// 재진단 첫 처리·확장소재 등록(네이버 호출 사슬)이 라우트 안에서 끝난다 — 기존 확장소재 라우트와 같은 상한.
export const maxDuration = 300;

export async function GET(request: Request) {
  return authenticated(async (ownerId) => jsonOk(await listActionRecords(ownerId, parseBody(boardActionListSchema, queryParams(request)))), request);
}

export async function POST(request: Request) {
  return authenticated(async (ownerId) => {
    const body = parseBody(boardActionSchema, await readJsonBody(request));
    try {
      const { record, created } = await executeBoardAction(ownerId, body);
      return jsonOk(record, created ? 201 : 200);
    } catch (error) {
      throw toAdsHttpError(error);
    }
  }, request, { requireOrigin: true });
}
