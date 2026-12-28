import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
export async function seoFreshness(ownerId: string, domainId: string, market: string) {
  const where = { domainId, market, scope: 'full', domain: { ownerId } };
  const [complete, attempt] = await Promise.all([
    prisma.seoAudit.findFirst({ where: { ...where, status: 'completed', completedAt: { not: null } }, select: { completedAt: true }, orderBy: { completedAt: 'desc' } }),
    prisma.seoAudit.findFirst({ where: { ...where, status: { in: ['partial', 'failed'] }, completedAt: { not: null } }, select: { completedAt: true, status: true }, orderBy: { completedAt: 'desc' } }),
  ]);
  const at = complete?.completedAt ?? null;
  const newerAttempt = attempt?.completedAt && (!at || attempt.completedAt > at) ? { status: attempt.status as 'partial' | 'failed', at: attempt.completedAt.toISOString() } : null;
  return { at: at?.toISOString() ?? null, newerAttempt };
}
export async function geoFreshness(ownerId: string, domainId: string, market: string) {
  const rows = await prisma.$queryRaw<{ at: Date | null }[]>(Prisma.sql`SELECT max(s.captured_at) AS at FROM visibility_snapshots s JOIN visibility_queries q ON q.id = s.query_id WHERE q.owner_id = ${ownerId} AND s.status = 'ok' AND COALESCE(s.capture_config->>'market', q.market) = ${market} AND (CASE WHEN s.capture_config IS NULL THEN q.domain_id ELSE s.capture_config->>'domainId' END) = ${domainId}`);
  return rows[0]?.at?.toISOString() ?? null;
}
