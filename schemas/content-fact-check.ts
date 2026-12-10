import { z } from 'zod';

const hit = z.object({ text: z.string(), sentence: z.string() }).strict();
/** 법률 사실표 대조 결과(lib/content/legal-review.ts) — 이 본문 판본(version)에만 유효 */
export const legalReviewSchema = z.object({
  version: z.string().max(80),
  model: z.string().max(40),
  checked_at: z.string().max(40),
  checked: z.number().int().min(0).max(40),
  items: z.array(z.object({
    sentence: z.string().max(300), verdict: z.enum(['conflict', 'not_covered']),
    fact_ids: z.array(z.string().max(10)).max(20), reason: z.string().max(400), fix: z.string().max(400),
  }).strict()).max(40),
}).strict();
export const factCheckResultSchema = z.object({
  unsupported_numbers: z.array(hit),
  forbidden_hits: z.array(hit.extend({ kind: z.enum(['not_supported', 'forbidden_claims']) })),
  warnings: z.array(z.enum(['brand_facts_missing', 'brand_facts_invalid'])),
  error: z.literal('fact_check_failed').nullable(),
  supported_keys: z.array(z.string().max(200)).max(2000).optional(),
  image_text: z.string().max(20000).optional(),
  /** 법률·제도 설명 문장(사람이 법령 원문과 대조) — lib/content/legal-claims.ts. 옛 기록에는 없다. */
  legal_claims: z.array(hit).max(40).optional(),
  legal_review: legalReviewSchema.optional(),
  /** 법률 대조 진행 중 표시(동시 요청 방지, lib/content/legal-review-store.ts) */
  legal_review_pending: z.object({ version: z.string().max(80), started_at: z.string().max(40) }).strict().optional(),
}).strict();
