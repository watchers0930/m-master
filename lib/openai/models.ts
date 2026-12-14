// lib/openai/models.ts — 작업 종류 → 모델·추론 강도 표, 모델별 단가, 호출 파라미터 (서버 전용, 단일 출처)
// gpt-4o·gpt-4o-mini 는 2027-01-14 API 종료(공식 대체 gpt-6-luna) — https://developers.openai.com/api/docs/deprecations
// 12-14 실제 운영 요청으로 블라인드 비교: 법률 블로그 솔 42 / 테라 41 / 루나 36(동의 주체 뒤바뀜) / gpt-4o 16(법률 오류 5건),
// 노출 판정은 솔·테라·루나 동점(45) → 품질이 걸린 작업은 솔, 판정·추출·도구 호출은 루나.
// 모델을 바꿀 때는 이 파일만 고친다(호출부는 작업 종류만 넘긴다).

export type AiTask = 'analysis' | 'chat' | 'tool' | 'mechanical';
type Effort = 'none' | 'low' | 'medium' | 'high';

/**
 * - analysis: 블로그 원고·광고 제안처럼 법률·사실 정확도가 품질을 좌우하는 생성
 * - chat: 대화형 답변(현재 m-master 에는 없음 — 표를 다른 프로젝트와 같은 모양으로 둔다)
 * - tool: function calling. 솔은 Chat Completions 에서 도구 호출 불가(12-14 실측 400), 루나·테라는 추론 강도 none 일 때만 가능
 * - mechanical: 판정·추출·제목/태그·이미지 확인
 */
export const AI_TASKS: Record<AiTask, { model: string; effort: Effort }> = {
  analysis: { model: 'gpt-6.2-sol', effort: 'medium' },
  chat: { model: 'gpt-6.2-sol', effort: 'low' },
  tool: { model: 'gpt-6-luna', effort: 'none' },
  mechanical: { model: 'gpt-6-luna', effort: 'none' },
};

// USD / 1M tokens (developers.openai.com/api/docs/pricing, 12-14 확인). 추론 토큰은 completion_tokens 에 포함돼 출력 단가로 과금된다.
const PRICE_USD: Record<string, { input: number; output: number }> = {
  'gpt-6.2-sol': { input: 2, output: 10 },
  'gpt-6-luna': { input: 0.1, output: 0.5 },
  'gpt-5.5': { input: 5, output: 30 },
  'gpt-4o': { input: 2.5, output: 10 },
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
};
export const KRW_PER_USD = 1400;

/** 표에 없는 모델은 0원으로 새지 않게 던진다(비용 원장·예산 한도가 틀어지는 것을 막는다). */
export function priceOf(model: string) {
  const price = PRICE_USD[model];
  if (!price) throw new Error(`unknown_model_price:${model}`);
  return price;
}

export function modelKrw(model: string, promptTokens: number, completionTokens: number): number {
  const price = priceOf(model);
  return Math.ceil(((promptTokens * price.input + completionTokens * price.output) / 1_000_000) * KRW_PER_USD);
}

/** 추론 토큰이 출력 상한을 먼저 써 버려 빈 답이 되지 않도록 추론이 켜진 작업에 더해 주는 여유분(쓴 만큼만 과금). */
export const REASONING_HEADROOM_TOKENS = 8000;

/** 긴 생성(원고) 1회 호출 옵션 — SDK 기본(600초·재시도 2회)이면 느린 응답·5xx 재시도가 함수 한도를 넘기고 중복 과금된다. */
export const LONG_CALL_OPTIONS = { timeout: 150_000, maxRetries: 0 } as const;

/**
 * 작업 종류에 맞는 chat.completions 파라미터.
 * - 추론 모델은 max_tokens 대신 max_completion_tokens(추론 토큰 포함)를 쓴다.
 * - temperature 는 추론 강도 none 일 때만 받는다(솔은 기본값 1만 허용 — 12-14 실측 400).
 */
export function chatParams(task: AiTask, opts: { maxOutput: number; temperature?: number; tools?: boolean }) {
  const { model, effort } = AI_TASKS[task];
  // 추론이 켜진 모델은 Chat Completions 에서 function tools 를 거절한다(12-14 실측 400) — 표를 바꿀 때 조용히 깨지지 않게 막는다.
  if (opts.tools && effort !== 'none') throw new Error(`tools_require_effort_none:${task}`);
  return {
    model,
    reasoning_effort: effort,
    max_completion_tokens: opts.maxOutput + (effort === 'none' ? 0 : REASONING_HEADROOM_TOKENS),
    ...(effort === 'none' && opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
  };
}

/** 사전 예약·사용량 추정용: 이 작업 호출이 쓸 수 있는 최대 출력(추론 토큰 포함) 토큰. */
export function maxCompletionTokens(task: AiTask, maxOutput: number) {
  return chatParams(task, { maxOutput }).max_completion_tokens;
}

/** 원고 최소 길이 — 이보다 짧으면 정상 원고로 보지 않는다(빈 답·추론만 하고 끝난 답). */
export const MIN_DRAFT_CHARS = 200;

/** 출력 상한에 걸려 잘린(finish_reason=length) 원고나 사실상 빈 원고는 실패로 던진다(비용 기록 뒤에 부른다). */
export function assertCompleteDraft(finishReason: string | null | undefined, text: string) {
  if (finishReason === 'length') throw new Error('generation_truncated');
  if (text.trim().length < MIN_DRAFT_CHARS) throw new Error('generation_empty');
}
