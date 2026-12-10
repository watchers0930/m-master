// lib/content/legal-review-store.ts — 검토 화면에서 법률 대조를 한 번 돌리고 그 결과를 fact_check.legal_review 에 저장한다.
// 사실 검사는 생성·변환·카페 파생·A/B·수정 6곳에서 만들어지지만, 법률 문장이 있으면 모두 사람 검토로 간다(requiresFactReview).
// 그래서 대조는 6곳에 끼우지 않고 사람이 보는 이 한 지점에서 한다.
// 판본 = '대조 입력의 내용'(문장 + 사실표 + 모델)의 해시. updated_at 은 승인·발행·예약처럼 본문과 무관한 변경에도 바뀌므로 쓰지 않는다
// (12-10 적대 검토 MED: 생성→승인→발행마다 같은 문장을 다시 과금). 본문이 바뀌면 수정 재검사가 fact_check 를 새로 만들어 결과가 사라진다.
// 동시 요청(탭 2개·다시 열기)은 '대조 중' 표시(legal_review_pending)를 조건부로 먼저 걸어 한 번만 AI 를 부른다.
// 원시 SQL 이라 updated_at 이 바뀌지 않는다 — 열려 있는 수정 화면이 '다른 곳에서 바뀜' 충돌을 내지 않게.
import { createHash } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { getClient } from '@/lib/claude/chat';
import { trackCost } from '@/lib/cost/tracker';
import { isBudgetExceeded } from '@/lib/cost/budget';
import { notFound, VisibilityError } from '@/lib/visibility/http';
import { factCheckResultSchema, legalReviewSchema } from '@/schemas/content-fact-check';
import type { LegalReview } from '@/types/content-fact-check';
import { legalFactsFor } from './legal-facts';
import { LEGAL_REVIEW_MODEL, estimateLegalReviewKrw, reviewLegalSentences, type LegalReviewLlm } from './legal-review';

/** 대조가 이보다 오래 '진행 중'이면 끊긴 것으로 보고 다시 잡는다(대조 30~50초, 라우트 상한 120초) */
const PENDING_STALE_MS = 180_000;

export function legalReviewVersion(sentences: string[], facts: unknown, model: string): string {
  return createHash('sha256').update(JSON.stringify({ sentences, facts, model })).digest('hex');
}

/** 대조할 법률 문장이 없거나(또는 법률 사실표가 없는 업종) 검사 기록이 깨졌으면 null */
export async function runLegalReview(ownerId: string, id: string, llm?: LegalReviewLlm, now = new Date()): Promise<LegalReview | null> {
  const row = await prisma.content.findFirst({ where: { id, ownerId }, select: { factCheck: true } });
  if (!row) notFound();
  const fc = factCheckResultSchema.safeParse(row.factCheck);
  const claims = fc.success ? fc.data.legal_claims ?? [] : [];
  if (!fc.success || !claims.length) return null;
  const setting = await prisma.setting.findUnique({ where: { ownerId }, select: { brandGuide: true } });
  const facts = legalFactsFor((setting?.brandGuide ?? {}) as Record<string, unknown>);
  if (!facts.length) return null;
  const sentences = claims.map(c => c.sentence);
  const version = legalReviewVersion(sentences, facts, LEGAL_REVIEW_MODEL);
  if (fc.data.legal_review?.version === version) return fc.data.legal_review;
  if (await isBudgetExceeded(ownerId)) throw new VisibilityError('budget_exceeded', '월 예산 한도를 넘어 법률 대조를 하지 않았습니다.', 429);

  // 같은 문장 목록일 때만(그사이 본문이 바뀌면 0행), 진행 중 표시가 없거나 오래됐을 때만 잡는다. 시각은 ISO 문자열 비교(시간대 무관).
  const claimsJson = JSON.stringify(claims);
  const pending = JSON.stringify({ version, started_at: now.toISOString() });
  const staleBefore = new Date(now.getTime() - PENDING_STALE_MS).toISOString();
  const claimed = await prisma.$executeRaw`UPDATE contents SET fact_check = jsonb_set(fact_check, '{legal_review_pending}', ${pending}::jsonb)
    WHERE id = ${id} AND owner_id = ${ownerId} AND fact_check -> 'legal_claims' = ${claimsJson}::jsonb
      AND (fact_check -> 'legal_review_pending' IS NULL OR (fact_check -> 'legal_review_pending' ->> 'started_at') < ${staleBefore})`;
  if (claimed !== 1) throw new VisibilityError('legal_review_in_progress', '다른 화면에서 법률 대조를 하는 중입니다. 잠시 후 결과가 나옵니다.', 409);

  let result: Awaited<ReturnType<typeof reviewLegalSentences>>;
  try {
    result = await reviewLegalSentences(llm ?? getClient(), sentences, facts);
  } catch (error) {
    // 원인을 남긴다 — 12-10 운영은 type 'Error' 만 남아 크레딧 소진(429 insufficient_quota)을 로컬 재현으로 찾았다.
    // OpenAI 오류의 상태·코드·메시지와 자체 검증 오류(legal_review_*) 메시지만, 길이를 잘라 남긴다(요청 본문·헤더는 남기지 않음, 401 메시지의 키 조각은 가림).
    const e = error as { name?: unknown; status?: unknown; code?: unknown; message?: unknown } | null;
    console.error('[legal-review] 대조 실패', { type: typeof e?.name === 'string' ? e.name : 'unknown',
      status: typeof e?.status === 'number' ? e.status : undefined, code: typeof e?.code === 'string' ? e.code : undefined,
      message: typeof e?.message === 'string' ? e.message.replace(/sk-[\w*-]+/gu, 'sk-***').slice(0, 200) : undefined });
    await prisma.$executeRaw`UPDATE contents SET fact_check = fact_check - 'legal_review_pending'
      WHERE id = ${id} AND owner_id = ${ownerId} AND (fact_check -> 'legal_review_pending' ->> 'version') = ${version}`;
    throw new VisibilityError('legal_review_unavailable', '법률 대조를 하지 못했습니다. 잠시 후 다시 시도하세요.', 503);
  }
  await trackCost({ ownerId, kind: 'chat', tokensIn: result.usage.prompt_tokens, tokensOut: result.usage.completion_tokens,
    krw: estimateLegalReviewKrw(result.usage), contentId: id });
  // 저장 형식이 깨지면 fact_check 전체 검증(수정 재검사·파생)이 실패한다 — 저장 전에 같은 스키마로 확인
  const review: LegalReview = legalReviewSchema.parse({ version, model: LEGAL_REVIEW_MODEL, checked_at: new Date().toISOString(),
    checked: sentences.length, items: result.items });
  const saved = await prisma.$executeRaw`UPDATE contents
    SET fact_check = (fact_check - 'legal_review_pending') || jsonb_build_object('legal_review', ${JSON.stringify(review)}::jsonb)
    WHERE id = ${id} AND owner_id = ${ownerId} AND fact_check -> 'legal_claims' = ${claimsJson}::jsonb`;
  if (saved !== 1) console.warn('[legal-review] 저장 0행(그사이 본문 수정)', { id });
  return review;
}
