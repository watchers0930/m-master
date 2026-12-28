import { prisma } from "@/lib/prisma";
import { filteredSamples } from "./sample-sql";
import { notFound } from "./http";
import type { EngineId, Market } from "@/types/visibility";

export type Scope = { market: Market; queryId?: string; domainId?: string; engine?: EngineId; from: string; to: string };
export async function checkScope(ownerId: string, scope: Scope) {
  const [domain, query] = await Promise.all([
    scope.domainId ? prisma.domain.findFirst({ where: { id: scope.domainId, ownerId }, select: { id: true } }) : true,
    scope.queryId ? prisma.visibilityQuery.findFirst({ where: { id: scope.queryId, ownerId }, select: { id: true } }) : true,
  ]);
  if (!domain || !query) notFound();
}
export function rangeStart(day: string) { return new Date(`${day}T00:00:00+09:00`); }
export function rangeEnd(day: string) { return new Date(`${day}T23:59:59.999+09:00`); }
export function scopeSql(ownerId: string, f: Scope) {
  return filteredSamples(ownerId, { ...f, from: rangeStart(f.from), to: rangeEnd(f.to) });
}
