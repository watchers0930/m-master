import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { after, decodeCursor, encodeCursor } from '@/lib/seo/pagination';
import type { ConsultingHistoryDTO, ConsultingReportSummaryDTO } from '@/types/consulting';
import { reportCost } from './cost';
import { summaryLines } from './summary-line';

const select = { id: true, domainId: true, status: true, failCode: true, model: true, createdAt: true, generatedAt: true, diagnosisSummary: true, ledgerId: true, reservedKrw: true, costKrw: true } satisfies Prisma.ConsultingReportSelect;
type Row = Prisma.ConsultingReportGetPayload<{ select: typeof select }>;
export async function getHistory(ownerId: string, input: { domainId: string; cursor?: string; limit: number }): Promise<ConsultingHistoryDTO> {
  const bound = { ownerId, domainId: input.domainId };
  const where = { ...bound, domain: { ownerId } };
  const orderBy = [{ createdAt: 'desc' as const }, { id: 'asc' as const }];
  const rows = await prisma.consultingReport.findMany({ where: { ...where, ...after(decodeCursor(input.cursor, bound), 'createdAt') }, select, orderBy, take: input.limit + 1 });
  const page = rows.slice(0, input.limit), last = page.at(-1);
  const nextCursor = rows.length > input.limit && last ? encodeCursor(last.createdAt, last.id, bound) : null;
  let completed = !input.cursor ? page.find(r => r.status === 'completed') ?? null : null;
  if (!input.cursor && !completed && nextCursor) completed = await prisma.consultingReport.findFirst({ where: { ...where, status: 'completed' }, select, orderBy });
  const lines = await summaryLines(ownerId, completed && !page.some(r => r.id === completed!.id) ? [...page, completed] : page);
  const dto = (r: Row): ConsultingReportSummaryDTO => ({ id: r.id, domainId: r.domainId, status: r.status as ConsultingReportSummaryDTO['status'], failCode: r.failCode, model: r.model, createdAt: r.createdAt.toISOString(), generatedAt: r.generatedAt?.toISOString() ?? null, summaryLine: lines.get(r.id) ?? null, cost: reportCost(r) });
  return { items: page.map(dto), nextCursor, pins: input.cursor ? null : { latestAttempt: page[0] ? dto(page[0]) : null, latestCompleted: completed ? dto(completed) : null } };
}
