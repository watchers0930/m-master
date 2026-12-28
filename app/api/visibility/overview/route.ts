import { authenticated, jsonOk, queryParams } from "@/lib/visibility/http";
import { visibilityOverview } from "@/lib/visibility/overview";
import { overviewSchema } from "@/schemas/visibility-overview";
export async function GET(request: Request) {
  return authenticated(async (ownerId) => jsonOk(await visibilityOverview(ownerId, overviewSchema.parse(queryParams(request)))), request);
}
