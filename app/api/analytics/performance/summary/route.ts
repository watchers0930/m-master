import { authenticated, jsonOk, queryParams } from '@/lib/visibility/http';
import { performanceQuerySchema } from '@/schemas/marketing-performance';
import { apiGa4Scope } from '@/lib/ga4/api';
import { performancePeriod } from '@/lib/marketing-performance/period';
import { summary } from '@/lib/marketing-performance/summary';
export async function GET(request: Request) {
  return authenticated(async ownerId => {
    const input = performanceQuerySchema.parse(queryParams(request));
    return jsonOk(await summary(ownerId, input.domain_id, await apiGa4Scope(ownerId, input.domain_id), performancePeriod(input.days)));
  }, request);
}
