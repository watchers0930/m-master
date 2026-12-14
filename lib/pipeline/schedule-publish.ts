import { expireClaims } from '@/lib/publish/claims';
import { prisma } from '@/lib/prisma';
import { publishContentNow,publishIdeaJob } from '@/lib/publish/service';
import { deriveCafeContent } from '@/lib/publish/derive';
import { VisibilityError } from '@/lib/visibility/errors';
import { pipelineOwners } from './owners';
import type { Channel } from '@/types/db';
/** A non-blog slot that failed this many times is parked as `failed` instead of re-sending every cycle (L9). */
export const MAX_SLOT_RETRIES = 3;
function failureCode(error: unknown) {
  return (error instanceof VisibilityError ? error.code : error instanceof Error ? error.name : 'unknown').slice(0, 100);
}
export async function publishScheduledContent(deadline=Date.now()+240000) {
  const result={ ok:true,social:[] as Record<string,unknown>[],cafe:[] as Record<string,unknown>[],idea_jobs:[] as Record<string,unknown>[],held:0,deadline_hit:false };
  await expireClaims();
  const cutoff = new Date();
  for await (const owner of pipelineOwners()) {
    if (Date.now()+30000>=deadline) { result.deadline_hit=true;break; }
    let cursor: { scheduledAt: Date; id: string } | undefined;
    while (Date.now()+30000 < deadline) {
      const slots=await prisma.scheduleSlot.findMany({ where:{ ownerId:owner.ownerId,status:'scheduled',retryCount:{ lt:MAX_SLOT_RETRIES },scheduledAt:{ lte:cutoff }, ...(cursor ? { OR: [{ scheduledAt:{ gt:cursor.scheduledAt,lte:cutoff } },{ scheduledAt:cursor.scheduledAt,id:{ gt:cursor.id } }] } : {}) },
        select:{ id:true,contentId:true,channel:true,scheduledAt:true,retryCount:true },orderBy:[{ scheduledAt:'asc' },{ id:'asc' }],take:20 });
      for (const slot of slots) {
        if (Date.now()+30000>=deadline) { result.deadline_hit=true;break; }
        if (!slot.contentId) continue;
        try {
          if (slot.channel==='blog') {
            const derived=await deriveCafeContent(owner.ownerId,slot.contentId);
            result.cafe.push({ slot_id:slot.id,...derived });
            continue;
          }
          const sent=await publishContentNow({ ownerId:owner.ownerId,contentId:slot.contentId,channel:slot.channel as Channel,trigger:'schedule',scheduleSlotId:slot.id });
          await prisma.scheduleSlot.updateMany({ where:{ id:slot.id,ownerId:owner.ownerId,status:'scheduled' },data:{
            status:'published',publishedAt:new Date(),externalId:sent.externalId,externalUrl:sent.externalUrl } });
          result.social.push({ slot_id:slot.id,status:'published' });
        } catch(error) {
          if (error instanceof VisibilityError && error.status===409) result.held++;
          else if (slot.channel==='blog') result.social.push({ slot_id:slot.id,status:'failed' });
          else {
            // Count the failure on the slot (code only, never upstream messages); park it at the cap.
            const exhausted=slot.retryCount+1>=MAX_SLOT_RETRIES;
            await prisma.scheduleSlot.updateMany({ where:{ id:slot.id,ownerId:owner.ownerId,status:'scheduled',retryCount:slot.retryCount },
              data:{ retryCount:{ increment:1 },lastError:failureCode(error),...(exhausted ? { status:'failed' } : {}) } });
            result.social.push({ slot_id:slot.id,status:exhausted ? 'failed_final' : 'failed' });
          }
        }
      }
      if (result.deadline_hit || slots.length < 20) break;
      const last = slots[slots.length-1];
      cursor = { scheduledAt:last.scheduledAt,id:last.id };
    }
    // 원본 블로그가 아직 게시 전인 카페 글은 게시 판정(parent_not_published)에서 막히므로 처음부터 고르지 않는다 —
    // 막힌 글이 앞 20자리를 차지해 뒤 글이 영영 안 나가고 15분마다 차단 감사 기록이 쌓이는 것을 막는다(12-14 독립 검토 MED).
    const children=await prisma.$queryRaw<{ id:string; channel:string }[]>`SELECT c.id,c.channel FROM contents c
      WHERE c.owner_id=${owner.ownerId} AND c.origin='auto' AND c.review_status='approved' AND c.status='draft'
        AND c.parent_content_id IS NOT NULL AND c.channel IN ('naver_cafe','facebook','instagram')
        AND NOT (c.channel='naver_cafe' AND EXISTS (SELECT 1 FROM contents p WHERE p.id=c.parent_content_id
          AND p.channel='blog' AND p.status<>'published'))
      ORDER BY c.reviewed_at ASC NULLS LAST,c.created_at ASC,c.id ASC LIMIT 20`;
    const channels=new Set<string>();
    for (const child of children) {
      if (Date.now()+30000>=deadline) { result.deadline_hit=true;break; }
      if (channels.has(child.channel)) continue;
      try {
        await publishContentNow({ ownerId:owner.ownerId,contentId:child.id,channel:child.channel as Channel,trigger:'schedule',dailyLimit:true });
        channels.add(child.channel);
        result.cafe.push({ content_id:child.id,status:'published' });
      } catch(error) {
        if (error instanceof VisibilityError && ['not_due','publish_in_progress'].includes(error.code)) channels.add(child.channel);
        result.held++;
      }
    }
    const jobs=await prisma.ideaPublishJob.findMany({ where:{ ownerId:owner.ownerId,status:'pending',scheduledAt:{ lte:new Date() },
      channel:{ in:['naver_cafe','facebook','instagram'] } },select:{ id:true },orderBy:{ scheduledAt:'asc' },take:20 });
    for (const job of jobs) {
      if (Date.now()+30000>=deadline) { result.deadline_hit=true;break; }
      try { await publishIdeaJob(owner.ownerId,job.id);result.idea_jobs.push({ id:job.id,status:'done' }); }
      catch(error) { if (error instanceof VisibilityError && error.status===409) result.held++;else result.idea_jobs.push({ id:job.id,status:'failed' }); }
    }
  }
  return result;
}
