import { authenticated, jsonOk, queryParams } from "@/lib/visibility/http";
import { citationList } from "@/lib/visibility/citation-list";
import { citationListSchema } from "@/schemas/visibility-overview";
export async function GET(request: Request) {
  return authenticated(async (ownerId) => jsonOk(await citationList(ownerId, citationListSchema.parse(queryParams(request)))), request);
}
