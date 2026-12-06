// 6-5 정기 SEO 재진단 크론(30분마다, 기본 꺼짐 — 주기를 켠 소유자만). 시작 + 정기 진단의 유료 제출 이어 가기(lib/seo/reaudit.ts).
import type { NextRequest } from "next/server";
import { verifyCronSecret } from "@/lib/cron/auth";
import { assessResult, cronName, outcomeOf, recordCronRun } from "@/lib/cron/heartbeat";
import { jsonError, jsonOk, VisibilityError } from "@/lib/visibility/http";
import { runScheduledReaudits } from "@/lib/seo/reaudit";
export const maxDuration = 300;
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  let authed = false;
  try {
    if (!verifyCronSecret(request)) throw new VisibilityError("unauthorized", "인증이 필요합니다.", 401);
    authed = true;
    const result = await runScheduledReaudits();
    const assessed = assessResult(result);
    await recordCronRun(cronName(request), assessed.outcome, assessed.code);
    return jsonOk(result);
  } catch (error) {
    if (authed) { const o = outcomeOf(error); await recordCronRun(cronName(request), o.outcome, o.code); }
    return jsonError(error);
  }
}
