// 전환 추적 설치 확인 크론(매일 KST 06:30, 4.5단계 — lib/ads/tracking/service.ts). 공통키가 있는 활성 계정의 랜딩 HTML 을 읽어 상태를 남긴다.
import type { NextRequest } from "next/server";
import { adsCronRequest } from "@/lib/ads/cron-http";
import { checkAllTracking } from "@/lib/ads/tracking/service";
export const maxDuration = 300;
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  return adsCronRequest(request, () => checkAllTracking());
}
