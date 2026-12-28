import { authenticated, jsonOk, queryParams } from '@/lib/visibility/http';
import { performanceQuerySchema } from '@/schemas/marketing-performance';
import { apiGa4Scope } from '@/lib/ga4/api';
import { performancePeriod } from '@/lib/marketing-performance/period';
import { ga4Sources } from '@/lib/marketing-performance/ga4-queries';
export async function GET(request: Request) {
  return authenticated(async ownerId => {
    const input = performanceQuerySchema.parse(queryParams(request));
    const period = performancePeriod(input.days), scope = await apiGa4Scope(ownerId, input.domain_id);
    return jsonOk({ period, sources: scope.ok ? await ga4Sources(scope.scope, period) : { state: scope.reason } });
  }, request);
}
