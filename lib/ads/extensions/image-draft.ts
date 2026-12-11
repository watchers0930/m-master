import type OpenAI from 'openai';
import { AdsHttpError } from '@/lib/ads/http';
import { getUserPlan, checkCostLimit, CostLimitExceededError } from '@/lib/billing/limits';
import { trackCost, type TrackCostOptions } from '@/lib/cost/tracker';
import { assertSquareIconModel, calcImageKrw, generateSquareIcon, ImageResponseError, ImageCallError, type ImagesClient } from '@/lib/openai/image';
import { base64ToBytes, readPngDimensions } from '@/lib/image/png';
import type { AdImageDraftDTO, AdImageDraftFailureDTO, AdImageDraftsDTO, AdImageFailureCode } from '@/types/ads';
import { IMAGE_SLOT_META, SOURCE_SIZE_PX, type ImageSlot } from './image-slots';
import { checkIconImage } from './image-check';

// 12-11 대장 지적 반영: 금지 조건만으로는 '미국식 단독주택·눈(감시당하는 느낌)·4장 구도 중복'이 나왔다.
// 한국 전세 맥락(아파트) · 긍정적 상징 · 모바일 썸네일(약 100px)에서도 읽히는 단순함 · 4장 한 세트의 통일된 화풍을 명시한다.
const STYLE = 'Glossy 3D icon illustration in a consistent set style, soft studio lighting, navy and teal palette with one small accent color, friendly and trustworthy mood, very simple bold shapes that stay recognizable as a small mobile thumbnail, subject centered and filling about 70 percent of the frame, smooth single-tone gradient background';
const TAIL = 'no text, no letters, no numbers, no logo, no watermark, no border, no margin, background fills the entire canvas edge to edge, no collage, no split panels, no real people, no human figures, no eyes, no surveillance cameras, documents and screens show only abstract lines';
const KOREAN_HOME = 'a modern South Korean high-rise apartment building (Korean apartment complex style, not a Western detached house)';
export const SLOT_PROMPTS: Record<ImageSlot, string> = {
  sub1: `${STYLE}. ${KOREAN_HOME} standing behind a property document, with a large magnifying glass inspecting the document, representing careful property rights analysis; ${TAIL}`,
  sub2: `${STYLE}. ${KOREAN_HOME} next to a round safety gauge whose needle points to a green check mark, representing a lease deposit risk check that ends safe; ${TAIL}`,
  sub3: `${STYLE}. ${KOREAN_HOME} with a friendly notification bell above it emitting soft signal waves, representing instant alerts when the property registry changes; ${TAIL}`,
  main: `${STYLE}. a small cluster of ${KOREAN_HOME}s inside a glowing translucent dome, with a few small sparkle stars suggesting AI, representing an AI service that keeps your home deposit safe; ${TAIL}`,
};
const MESSAGES = {
  ads_image_unavailable: '이미지 생성 서비스에 연결하지 못했습니다. 과금 여부를 확인할 수 없으니 자동으로 다시 시도하지 않습니다.',
  ads_image_invalid: '생성된 이미지가 규격(1024×1024 PNG)과 달라 사용하지 않았습니다. 생성 비용은 기록되었습니다.',
  ads_image_too_large: '이미지 응답이 너무 커서 받을 수 없습니다. 생성 비용은 기록되었습니다.',
} as const;
const SAFE_RESPONSE_BYTES = 4_000_000;
export type ImageDraftDeps = {
  images?: ImagesClient; llm?: Pick<OpenAI, 'chat'>;
  record?: (entry: TrackCostOptions) => Promise<void>; costGate?: (ownerId: string) => Promise<void>;
};
class LedgerError extends Error { constructor(public slot: ImageSlot) { super(); } }
function failure(slot: ImageSlot, code: AdImageFailureCode, costKrw: number, chargeUnknown = false): AdImageDraftFailureDTO {
  return { slot, code, message: MESSAGES[code], costKrw, chargeUnknown };
}

export async function createImageDrafts(ownerId: string, slot: ImageSlot, deps: ImageDraftDeps = {}): Promise<AdImageDraftsDTO> {
  try { assertSquareIconModel(); } catch {
    throw new AdsHttpError('ads_image_model_unsupported', '이미지 생성 모델 설정이 이 기능을 지원하지 않습니다. 관리자에게 문의하세요.', 503);
  }
  try {
    await (deps.costGate ?? (async (id) => checkCostLimit(id, await getUserPlan(id))))(ownerId);
  } catch (error) {
    if (error instanceof CostLimitExceededError) throw new AdsHttpError('ads_cost_limit', '이번 달 AI 비용 한도에 도달해 이미지를 만들지 않았습니다.', 409);
    throw error;
  }
  let recorded = 0;
  let aborted = false;
  let lastFailedSlot: ImageSlot | undefined;
  const record = deps.record ?? ((entry: TrackCostOptions) => trackCost(entry, { strict: true }));
  const forSlot = (current: ImageSlot) => async (entry: TrackCostOptions) => {
    try { await record(entry); recorded += entry.krw; }
    catch (error) { console.error('[ads] image draft ledger failed', { slot: current, type: error instanceof Error ? error.name : 'UnknownError' }); aborted = true; lastFailedSlot = current; throw new LedgerError(current); }
  };
  async function runSlot(current: ImageSlot): Promise<AdImageDraftDTO | AdImageDraftFailureDTO> {
    let b64 = '';
    try { b64 = (await generateSquareIcon(SLOT_PROMPTS[current], deps.images)).b64; }
    catch (error) {
      console.error('[ads] image draft image failed', { slot: current, type: error instanceof ImageCallError ? error.errorType : error instanceof Error ? error.name : 'UnknownError', status: error instanceof ImageCallError ? error.status : undefined });
      if (!(error instanceof ImageResponseError)) return failure(current, 'ads_image_unavailable', 0, true);
    }
    const recordSlot = forSlot(current);
    const imageCost = calcImageKrw();
    await recordSlot({ ownerId, kind: 'ads', tokensIn: 0, tokensOut: 0, krw: imageCost });
    const bytes = base64ToBytes(b64);
    const size = bytes && readPngDimensions(bytes);
    if (!size || size.width !== SOURCE_SIZE_PX || size.height !== SOURCE_SIZE_PX) return failure(current, 'ads_image_invalid', imageCost);
    if (aborted) return failure(current, 'ads_image_invalid', imageCost);
    const checked = await checkIconImage(b64, ownerId, recordSlot, deps.llm, current);
    return { slot: current, label: IMAGE_SLOT_META[current].label, b64Png: b64, check: checked.check, costKrw: imageCost + checked.costKrw };
  }
  const results = await Promise.allSettled([slot].map(runSlot));
  if (lastFailedSlot) throw new AdsHttpError('ads_cost_ledger_failed', '비용 기록에 실패해 작업을 멈췄습니다. 관리자가 비용 원장을 확인해야 합니다.', 500, { slot: lastFailedSlot, costKrw: recorded });
  const images: AdImageDraftDTO[] = [], failed: AdImageDraftFailureDTO[] = [];
  for (const result of results) {
    if (result.status === 'rejected') throw result.reason;
    if ('b64Png' in result.value) images.push(result.value); else failed.push(result.value);
  }
  const data: AdImageDraftsDTO = { images, failed, costKrw: recorded };
  if (Buffer.byteLength(JSON.stringify({ data }), 'utf8') > SAFE_RESPONSE_BYTES) {
    failed.push(...images.map((image) => failure(image.slot, 'ads_image_too_large', image.costKrw)));
    images.length = 0;
  }
  if (failed.length) {
    const item = failed[0];
    throw new AdsHttpError(item.code, item.message, item.code === 'ads_image_unavailable' ? 503 : 502,
      item.chargeUnknown ? { slot: item.slot, costKrw: item.costKrw, chargeUnknown: true } : { slot: item.slot, costKrw: item.costKrw });
  }
  return data;
}
