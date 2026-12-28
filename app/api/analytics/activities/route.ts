import { authenticated, jsonOk, parseBody, queryParams, readJsonBody } from '@/lib/visibility/http';
import { activitiesQuerySchema, activitySchema, emptyQuerySchema } from '@/schemas/marketing-performance';
import { performancePeriod } from '@/lib/marketing-performance/period';
import { listActivities, createActivity } from '@/lib/marketing-performance/activities';
export async function GET(request: Request) {
  return authenticated(async ownerId => {
    const input = activitiesQuerySchema.parse(queryParams(request));
    return jsonOk(await listActivities(ownerId, performancePeriod(input.days)));
  }, request);
}
export async function POST(request: Request) {
  return authenticated(async ownerId => {
    emptyQuerySchema.parse(queryParams(request));
    return jsonOk(await createActivity(ownerId, parseBody(activitySchema, await readJsonBody(request))), 201);
  }, request, { requireOrigin: true });
}
