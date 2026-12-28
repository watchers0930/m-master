import { seoOverview } from "@/lib/seo/overview";
import { authenticated, jsonOk, queryParams } from "@/lib/visibility/http";
import { overviewSchema } from "@/schemas/seo";

export async function GET(request: Request) {
  return authenticated(async ownerId => jsonOk(await seoOverview(ownerId, overviewSchema.parse(queryParams(request)).domainId)), request);
}
