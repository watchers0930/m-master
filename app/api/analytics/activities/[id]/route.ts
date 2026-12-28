import { authenticated, jsonOk, queryParams } from '@/lib/visibility/http';
import { emptyQuerySchema } from '@/schemas/marketing-performance';
import { deleteActivity } from '@/lib/marketing-performance/activities';
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  return authenticated(async ownerId => {
    emptyQuerySchema.parse(queryParams(request));
    return jsonOk(await deleteActivity(ownerId, (await context.params).id));
  }, request, { requireOrigin: true });
}
