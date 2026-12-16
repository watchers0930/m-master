// app/api/consulting/board/route.ts — 실행 보드 목록(GET, minteq 설계 §3.1). 무과금·외부 호출 없음(근거는 DB 일괄 조회).
// 호출부: app/(dashboard)/consulting/board/api.ts getBoard.
import { authenticated, jsonOk, parseBody, queryParams } from "@/lib/visibility/http";
import { boardQuerySchema } from "@/schemas/board";
import { boardPage } from "@/lib/board/items";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return authenticated(async (ownerId) => {
    const q = parseBody(boardQuerySchema, queryParams(request));
    return jsonOk(await boardPage(ownerId, q));
  }, request);
}
