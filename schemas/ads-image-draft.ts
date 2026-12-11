import { z } from 'zod';
import { IMAGE_SLOTS } from '@/lib/ads/extensions/image-slots';
export const adImageDraftBodySchema = z.strictObject({ slot: z.enum(IMAGE_SLOTS) });
export const adImageCheckSchema = z.object({
  hasText: z.boolean(), hasLogo: z.boolean(), hasContact: z.boolean(),
  hasBorderOrMargin: z.boolean(), isComposite: z.boolean(), notes: z.string(),
});

// 이미지 확장소재 등록(POST /api/ads/groups/[id]/extensions/images). 형태만 — 640×640·PNG·5MB·이름·주소 규칙은 서버(image-apply.ts)가 다시 본다.
const MAX_B64_CHARS = 7_000_000; // 5MB 원본의 base64 ≈ 6.7MB
const imageB64 = z.string().min(100).max(MAX_B64_CHARS);
export const adImageRegisterSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('POWER_LINK_IMAGE'), image: imageB64 }),
  z.strictObject({
    type: z.literal('IMAGE_SUB_LINKS'),
    items: z.array(z.strictObject({ name: z.string().max(50), final: z.string().max(500), image: imageB64 })).length(3),
  }),
]);
export type AdImageRegisterInput = z.infer<typeof adImageRegisterSchema>;
