import { authenticated, readJsonBody } from '@/lib/visibility/http';
import { streamGenerate } from '@/lib/content/generate-stream';
export const maxDuration=300; // 원고는 추론 모델(솔) — 생성 30~35초 + 검수·이미지·카페 파생(12-14 실측·독립 검토 H1)
const SSE_HEADERS = { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' };
export async function POST(request: Request) {
  return authenticated(async ownerId => new Response(await streamGenerate(ownerId, await readJsonBody(request)), { headers: SSE_HEADERS }),
    request, { requireOrigin: true });
}
