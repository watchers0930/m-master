import { prisma } from "@/lib/prisma";
import type { EngineId } from "@/types/visibility";
import type { EngineCost } from "@/types/visibility-overview";
import { captureReserveKrw } from "./budget";

export function captureReserve(engines: EngineId[]) {
  const byEngine = engines.map((engine) => ({ engine, krw: captureReserveKrw(engine) }));
  return { byEngine, totalKrw: byEngine.reduce((sum, item) => sum + item.krw, 0) };
}
export async function engineCosts(ownerId: string): Promise<EngineCost[]> {
  const now = new Date();
  const rows = await prisma.visibilitySnapshot.groupBy({
    by: ["engine"],
    where: { query: { ownerId }, status: { in: ["ok", "no_result"] }, capturedAt: { gte: new Date(now.getTime() - 30 * 86400000), lte: now } },
    _avg: { costKrw: true }, _count: { _all: true },
  });
  return rows.map((row) => ({ engine: row.engine as EngineId, averageKrw: row._avg.costKrw ?? 0, samples: row._count._all }));
}
