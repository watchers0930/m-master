import { z } from 'zod';

const hit = z.object({ text: z.string(), sentence: z.string() }).strict();
export const factCheckResultSchema = z.object({
  unsupported_numbers: z.array(hit),
  forbidden_hits: z.array(hit.extend({ kind: z.enum(['not_supported', 'forbidden_claims']) })),
  warnings: z.array(z.enum(['brand_facts_missing', 'brand_facts_invalid'])),
  error: z.literal('fact_check_failed').nullable(),
  supported_keys: z.array(z.string().max(200)).max(2000).optional(),
  image_text: z.string().max(20000).optional(),
  /** 법률·제도 설명 문장(사람이 법령 원문과 대조) — lib/content/legal-claims.ts. 옛 기록에는 없다. */
  legal_claims: z.array(hit).max(40).optional(),
}).strict();
