// app/api/seo/reaudit/route.ts — 6-5 정기 SEO 재진단 주기 조회(GET)·변경(PUT, 같은 출처 증명). 소유자 본인 설정만.
import { authenticated, jsonOk, parseBody, readJsonBody } from "@/lib/visibility/http";
import { logAudit } from "@/lib/audit/logger";
import { getReauditDays, setReauditDays } from "@/lib/seo/reaudit";
import { seoReauditSchema } from "@/schemas/seo";

export async function GET(request: Request) {
  return authenticated(async (ownerId) => jsonOk({ days: await getReauditDays(ownerId) }), request);
}

export async function PUT(request: Request) {
  return authenticated(async (ownerId) => {
    const { days } = parseBody(seoReauditSchema, await readJsonBody(request));
    await setReauditDays(ownerId, days);
    await logAudit({ actor: ownerId, action: "seo.reaudit.set", targetType: "settings", targetId: ownerId, payload: { days } });
    return jsonOk({ days });
  }, request, { requireOrigin: true });
}
