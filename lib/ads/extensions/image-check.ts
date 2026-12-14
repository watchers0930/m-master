import type OpenAI from 'openai';
import { getClient, toChatUsage, calcChatKrw } from '@/lib/claude/chat';
import { AI_TASKS, chatParams } from '@/lib/openai/models';
import type { TrackCostOptions } from '@/lib/cost/tracker';
import { adImageCheckSchema } from '@/schemas/ads-image-draft';
import type { AdImageCheck } from '@/types/ads';
import type { ImageSlot } from './image-slots';

const SYSTEM = 'Inspect the image for text or numbers, logos or watermarks, contact details including URLs and addresses, borders or margins, and composites or split panels. Return JSON with boolean keys hasText, hasLogo, hasContact, hasBorderOrMargin, isComposite and a string notes. Write notes in Korean as one short sentence (화면에 그대로 보인다).';
const USER = 'Inspect this image and return the JSON assessment.';

export async function checkIconImage(
  b64: string, ownerId: string, record: (entry: TrackCostOptions) => Promise<void>, llm?: Pick<OpenAI, 'chat'>, slot?: ImageSlot,
): Promise<{ check: AdImageCheck | null; costKrw: number }> {
  let response;
  try {
    response = await (llm ?? getClient()).chat.completions.create({
      ...chatParams('mechanical', { maxOutput: 300, temperature: 0 }), response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: [
        { type: 'text', text: USER }, { type: 'image_url', image_url: { url: `data:image/png;base64,${b64}`, detail: 'high' } },
      ] }],
    }, { timeout: 60_000, maxRetries: 0 });
  } catch (error) {
    const status = typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number' ? error.status : undefined;
    console.error('[ads] image draft vision failed', { slot, type: error instanceof Error ? error.name : 'UnknownError', status });
    return { check: null, costKrw: 0 };
  }
  const usage = response.usage ? toChatUsage(response.usage) : toChatUsage({
    prompt_tokens: Buffer.byteLength(SYSTEM + USER, 'utf8') + 1000, completion_tokens: 300,
  });
  const costKrw = calcChatKrw(usage, AI_TASKS.mechanical.model);
  await record({ ownerId, kind: 'ads', tokensIn: usage.prompt_tokens, tokensOut: usage.completion_tokens, krw: costKrw });
  try {
    const result = adImageCheckSchema.safeParse(JSON.parse(response.choices[0]?.message?.content ?? ''));
    if (!result.success) console.error('[ads] image draft vision response failed', { slot, type: 'ValidationError' });
    return { check: result.success ? { ...result.data, notes: result.data.notes.slice(0, 300) } : null, costKrw };
  } catch (error) {
    console.error('[ads] image draft vision response failed', { slot, type: error instanceof Error ? error.name : 'UnknownError' });
    return { check: null, costKrw };
  }
}
