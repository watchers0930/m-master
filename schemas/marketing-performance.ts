import { z } from 'zod';
import { ga4QuerySchema } from '@/schemas/ga4';
import { kstDate } from '@/lib/ads/alerts';

const days = z.enum(['7', '30', '90']).default('30').transform(v => Number(v) as 7 | 30 | 90);
export const performanceQuerySchema = ga4QuerySchema.extend({ days }).strict();
export const activitiesQuerySchema = z.object({ days }).strict();
export const emptyQuerySchema = z.object({}).strict();
export const activitySchema = z.strictObject({
  // Control characters are rejected after trimming.
  // eslint-disable-next-line no-control-regex
  title: z.string({ error: '제목을 입력하세요.' }).trim().min(1, '제목을 입력하세요.').max(200, '제목은 200자 이내로 입력하세요.').refine(v => !/[\x00-\x1f\x7f-\x9f]/.test(v), '제어문자를 사용할 수 없습니다.'),
  url: z.string({ error: '올바른 HTTP 주소를 입력하세요.' }).transform((value, ctx) => {
    try {
      const u = new URL(value);
      if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.href.length > 2000) throw new Error();
      return u.href;
    } catch { ctx.addIssue({ code: 'custom', message: '올바른 HTTP 주소를 입력하세요.' }); return z.NEVER; }
  }),
  kind: z.enum(['blog', 'press', 'ad', 'other'], { error: '올바른 활동 종류를 선택하세요.' }),
  activity_date: z.string({ error: '유효한 활동 날짜를 입력하세요.' }).refine(v => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const d = new Date(v + 'T00:00:00Z');
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v && v >= '2020-01-01' && v <= kstDate(new Date());
  }, '유효한 활동 날짜를 입력하세요.'),
}, { error: '허용되지 않은 항목이 포함되어 있습니다.' });
export type ActivityInput = z.infer<typeof activitySchema>;
