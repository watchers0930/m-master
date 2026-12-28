import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit/logger';
import { VisibilityError, notFound } from '@/lib/visibility/http';
import { kstDate } from '@/lib/ads/alerts';
import type { ActivityInput } from '@/schemas/marketing-performance';
import type { ActivitiesData, ActivityItem, ActivityKind, PerformancePeriod } from '@/types/marketing-performance';
import { shiftDate } from './period';

type Manual = Pick<import('@prisma/client').MarketingExternalActivity, 'id' | 'title' | 'url' | 'kind' | 'activityDate'>;
function safeUrl(value: string | null): string | null {
  if (!value) return null;
  try { const u = new URL(value); return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password ? u.href : null; } catch { return null; }
}
function manualItem(row: Manual): ActivityItem {
  return { id: row.id, origin: 'manual', date: row.activityDate.toISOString().slice(0,10), title: row.title,
    kind: row.kind as ActivityKind, url: row.url, url_text: null, target_name: null, possible_duplicate: false, deletable: true };
}
export async function listActivities(ownerId: string, period: PerformancePeriod): Promise<ActivitiesData> {
  const from = period.current.from, to = shiftDate(period.current.to, 1);
  const start = new Date(Date.parse(from + 'T00:00:00Z') - 9 * 3600000);
  const end = new Date(Date.parse(shiftDate(to, 1) + 'T00:00:00Z') - 9 * 3600000);
  const select = { id: true, channel: true, publishedAt: true, externalUrl: true, targetName: true, content: { select: { topic: true } } } as const;
  const [published, undated, external] = await Promise.all([
    prisma.scheduleSlot.findMany({ where: { ownerId, status: 'published', publishedAt: { gte: start, lt: end } }, select, orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }], take: 301 }),
    prisma.scheduleSlot.findMany({ where: { ownerId, status: 'published', publishedAt: null }, select, orderBy: { id: 'desc' }, take: 20 }),
    prisma.marketingExternalActivity.findMany({ where: { ownerId, activityDate: { gte: new Date(from), lte: new Date(to) } }, select: { id: true, title: true, url: true, kind: true, activityDate: true }, orderBy: [{ activityDate: 'desc' }, { id: 'desc' }], take: 301 }),
  ]);
  const convert = (row: typeof published[number]): Omit<ActivityItem, 'date'> => {
    const kind = row.channel === 'naver_cafe' ? 'cafe' : (['blog','instagram','facebook'].includes(row.channel) ? row.channel : 'other') as ActivityItem['kind'];
    const label: Record<string,string> = { blog: '블로그', cafe: '카페', instagram: '인스타그램', facebook: '페이스북', other: '기타' };
    const url = safeUrl(row.externalUrl);
    return { id: row.id, origin: 'published', title: row.content?.topic || `${label[kind]} 발행`, kind, url,
      url_text: !url && row.externalUrl ? row.externalUrl.slice(0,200) : null, target_name: row.targetName, possible_duplicate: false, deletable: false };
  };
  const items: ActivityItem[] = [
    ...published.slice(0,300).map(row => ({ ...convert(row), date: kstDate(row.publishedAt!) })),
    ...external.slice(0,300).map(manualItem),
  ];
  const publishedUrls = new Set(items.filter(i => i.origin === 'published' && i.url).map(i => i.url));
  const manualUrls = new Set(items.filter(i => i.origin === 'manual' && i.url).map(i => i.url));
  for (const item of items) item.possible_duplicate = !!item.url && (item.origin === 'manual' ? publishedUrls : manualUrls).has(item.url);
  items.sort((a,b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  return { range: { from, to }, items, undated: undated.map(convert), truncated: published.length > 300 || external.length > 300 };
}
export async function createActivity(ownerId: string, input: ActivityInput): Promise<ActivityItem> {
  if (await prisma.marketingExternalActivity.count({ where: { ownerId } }) >= 1000) throw new VisibilityError('limit_exceeded', '활동은 최대 1,000건까지 등록할 수 있습니다.', 409);
  let row: Manual;
  try {
    row = await prisma.marketingExternalActivity.create({ data: { ownerId, title: input.title, url: input.url, kind: input.kind, activityDate: new Date(input.activity_date + 'T00:00:00Z') }, select: { id: true, title: true, url: true, kind: true, activityDate: true } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new VisibilityError('conflict', '이미 등록된 활동입니다.', 409);
    throw error;
  }
  await logAudit({ actor: ownerId, action: 'marketing.activity.create', targetType: 'marketing_external_activity', targetId: row.id });
  return manualItem(row);
}
export async function deleteActivity(ownerId: string, id: string): Promise<{ id: string; deleted: true }> {
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(id)) notFound();
  const result = await prisma.marketingExternalActivity.deleteMany({ where: { id, ownerId } });
  if (!result.count) notFound();
  await logAudit({ actor: ownerId, action: 'marketing.activity.delete', targetType: 'marketing_external_activity', targetId: id });
  return { id, deleted: true };
}
