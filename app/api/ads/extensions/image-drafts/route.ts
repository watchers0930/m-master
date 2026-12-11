import { adsRoute } from '@/lib/ads/http';
import { createImageDrafts } from '@/lib/ads/extensions/image-draft';
import { jsonOk, parseBody, readJsonBody } from '@/lib/visibility/http';
import { adImageDraftBodySchema } from '@/schemas/ads-image-draft';

export const maxDuration = 300;
export function POST(request: Request): Promise<Response> {
  return adsRoute(request, async (ownerId) => {
    const { slot } = parseBody(adImageDraftBodySchema, await readJsonBody(request));
    return jsonOk(await createImageDrafts(ownerId, slot));
  });
}
