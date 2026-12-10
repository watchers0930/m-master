import { NextResponse } from 'next/server';
import { authenticated } from '@/lib/visibility/http';
import { contentIdSchema } from '@/schemas/content';
import { runLegalReview } from '@/lib/content/legal-review-store';
type Context = { params: Promise<{ id: string }> };
// 대조 1회 30~50초(12-10 실측) — 기본 제한보다 길게
export const maxDuration = 120;
/** POST /api/content/[id]/legal-review — 법률 문장을 법률 사실표와 대조(본인 글만, 같은 판본은 저장된 결과) */
export async function POST(request: Request, context: Context) {
  return authenticated(async ownerId => NextResponse.json({
    data: await runLegalReview(ownerId, contentIdSchema.parse((await context.params).id)), error: null,
  }), request, { requireOrigin: true });
}
