// /api/content/[id]/blog-published — 대장이 직접 올린 네이버 블로그 글의 게시 기록(POST)·기록 취소(DELETE) (lib/publish/blog-manual.ts)
import { NextResponse } from 'next/server';
import { authenticated } from '@/lib/visibility/http';
import { blogPublishedSchema, contentIdSchema } from '@/schemas/content';
import { recordManualBlogPost, undoManualBlogPost } from '@/lib/publish/blog-manual';
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return authenticated(async ownerId => {
    const id = contentIdSchema.parse((await context.params).id);
    const { url } = blogPublishedSchema.parse(await request.json());
    const result = await recordManualBlogPost(ownerId, id, url);
    return NextResponse.json({ data: { id, url: result.url, cafe: result.cafe }, error: null });
  }, request, { requireOrigin: true });
}
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  return authenticated(async ownerId => {
    const id = contentIdSchema.parse((await context.params).id);
    return NextResponse.json({ data: await undoManualBlogPost(ownerId, id), error: null });
  }, request, { requireOrigin: true });
}
