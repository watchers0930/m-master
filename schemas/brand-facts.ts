import { z } from 'zod';

export const brandFactSchema = z.object({
  text: z.string().trim().min(1).max(200),
  source: z.string().trim().min(1).max(1000),
  verifiedAt: z.iso.date(),
}).strict();

export const brandFactsSchema = z.object({
  capabilities: z.array(brandFactSchema).max(100).optional(),
  not_supported: z.array(brandFactSchema).max(100).optional(),
  forbidden_claims: z.array(brandFactSchema).max(100).optional(),
});

/** Preserve existing brand_guide fields while validating every known fact field. */
export const brandGuideSchema = brandFactsSchema.catchall(z.json())
  .refine(value => Buffer.byteLength(JSON.stringify(value)) <= 65536, '브랜드 설정은 64KB 이하여야 합니다');
