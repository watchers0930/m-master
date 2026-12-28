import { authenticated, jsonOk, queryParams } from '@/lib/visibility/http';
import { weeklyQuerySchema } from '@/schemas/consulting';
import { weeklyReview } from '@/lib/consulting/weekly';
export async function GET(request: Request) {
  return authenticated(async ownerId => jsonOk(await weeklyReview(ownerId, weeklyQuerySchema.parse(queryParams(request)).domainId)), request);
}
