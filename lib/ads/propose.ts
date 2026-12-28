// lib/ads/propose.ts — AI 광고 제안 초안 생성(LLM 호출 + 서버 검증 + 1회 교정). DB는 비용 원장만 쓴다(제안 저장은 proposals.ts).
// 절차:
//   1) 첫 호출 → JSON.parse → zod 형태(proposalLlmOutputSchema, 모르는 필드 버림) → checkPayload(개수·입찰·리서치 키워드·근거 덮어쓰기)
//      → lintPayload(소재·키워드 린트).
//   2) 형태·입찰 위반 또는 린트 위반이 있으면 교정 호출 1회(MAX_REPAIR_CALLS). 그 뒤에는 다시 부르지 않는다.
//   3) 최종 후보가 형태·입찰을 통과하면 남은 린트 위반과 함께 돌려준다(승인은 위반 0일 때만 — proposal-review.ts).
//      교정 답이 형태 위반이고 첫 답은 형태가 유효했다면 첫 답을 쓴다. 둘 다 무효면 502 ads_proposal_invalid.
// 비용: 매 호출 직후(검증 전) trackCost(kind 'ads', strict) — 검증에 실패해도 기록한다. 사용량이 없으면 보수적 추정.
// LLM 장애(throw)는 503 ads_llm_unavailable(응답이 없어 사용량을 모르므로 원장에 쓰지 않는다). SDK 재시도는 끈다(중복 과금 방지).
// 시간: clock(요청 마감)이 있으면 AI 제한 = min(120초, 남은 시간). 15초 미만이면 호출하지 않고 503 ads_time_exhausted,
//       교정은 건너뛴다. 교정 호출이 실패해도(장애·시간 초과) 형태가 유효한 첫 답은 린트 위반과 함께 쓴다.
import type OpenAI from "openai";
import { toChatUsage } from "@/lib/claude/chat";
import { chatParams } from "@/lib/openai/models";
import { trackCost } from "@/lib/cost/tracker";
import { proposalLlmOutputSchema } from "@/schemas/ads-proposal";
import type { AdProposalKind, ProposalLintIssue, ProposalPayload, ProposalSourceKeyword } from "@/types/ads";
import { AdsHttpError } from "./http";
import type { Caps } from "./invariants";
import { checkPayload, lintPayload, lintProblems, shapeProblems, type Problem } from "./proposal-check";
import {
  buildProposalMessages, calcChatKrw, estimateUsage, MAX_OUTPUT_TOKENS, MAX_PROMPT_KEYWORDS, MAX_REPAIR_CALLS, PROPOSAL_MODEL, PROPOSAL_TASK,
  repairMessages, type ChatMessage, type SeedSource,
} from "./proposal-prompt";

export { MAX_REPAIR_CALLS } from "./proposal-prompt";

export type LlmClient = Pick<OpenAI, "chat">;
export type GenerateInput = {
  ownerId: string;
  kind: AdProposalKind;
  caps: Caps;
  seeds: readonly string[];
  /** manual이면 프롬프트가 모든 그룹을 수동 씨앗 주제로 묶는다 */
  seedSource: SeedSource;
  stats: readonly ProposalSourceKeyword[];
  /** 요청 마감(없으면 단계별 제한만 — 테스트·기존 호출) */
  clock?: RequestClock;
};
export type GenerateResult = {
  payload: ProposalPayload;
  lintIssues: ProposalLintIssue[];
  costKrw: number;
  /** 프롬프트에 넣은(=근거로 쓴) 통계 */
  sourceKeywords: ProposalSourceKeyword[];
};

const LLM_TIMEOUT_MS = 120_000; // 추론 모델(솔)은 4천 토큰 JSON 에 45초 안팎(12-14 실측) — 60초면 끊길 수 있다

// 요청 마감: 라우트 maxDuration(300초)을 단계별 제한의 합(네이버 7회×45초 + AI 2회×120초 ≈ 555초)이 넘던 구조를
// 요청 하나의 마감으로 묶는다. 네이버 조회는 AI 몫을 남긴 만큼만, AI 호출은 남은 시간 안에서만, 교정은 시간이 될 때만.
/** 라우트 300초 − 저장·응답 몫 30초 */
export const REQUEST_WORK_MS = 270_000;
/** 네이버 조회가 남겨 둘 AI 몫(첫 호출이 들어갈 시간) */
export const LLM_RESERVE_MS = 60_000;
/** 이보다 적게 남으면 AI 호출을 시작하지 않는다(끊길 호출을 시작하지 않게 — 끊긴 호출은 사용량을 몰라 원장에 남지 않는다) */
export const MIN_LLM_MS = 15_000;
export type RequestClock = { at: number; now: () => number };
export const requestClock = (now: () => number = Date.now): RequestClock => ({ at: now() + REQUEST_WORK_MS, now });
const leftMs = (clock: RequestClock) => clock.at - clock.now();
/** 네이버 호출 예산(NaverAdsBudget): 남은 시간에서 AI 몫을 뺀 만큼. ≤ 0이면 클라이언트가 보내지 않는다(ads_unavailable). */
export const naverBudget = (clock: RequestClock) => () => leftMs(clock) - LLM_RESERVE_MS;
/** AI 호출(첫 호출·교정)을 시작할 시간이 남았나 */
export const hasLlmTime = (clock?: RequestClock) => !clock || leftMs(clock) >= MIN_LLM_MS;
const timeExhausted = () =>
  new AdsHttpError("ads_time_exhausted", "네이버·AI 응답이 늦어 처리 시간이 부족했습니다. 잠시 후 다시 시도하세요.", 503);

/** 교정 호출이 응답을 받지 못한 실패(원장 기록 실패 등 다른 오류는 삼키지 않는다) */
export const isLlmFailure = (error: unknown) =>
  error instanceof AdsHttpError && (error.code === "ads_llm_unavailable" || error.code === "ads_time_exhausted");

type Candidate ={ payload: ProposalPayload; lintIssues: ProposalLintIssue[] } | { payload: null; problems: Problem[] };

function evaluate(text: string, input: GenerateInput, stats: readonly ProposalSourceKeyword[]): Candidate {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { payload: null, problems: [{ path: "(root)", rule: "invalid_json", message: "응답이 JSON 객체 하나가 아닙니다." }] };
  }
  const shape = proposalLlmOutputSchema.safeParse(json);
  if (!shape.success) return { payload: null, problems: shapeProblems(shape.error) };
  const checked = checkPayload(shape.data, { kind: input.kind, caps: input.caps, stats, source: "llm" });
  if (checked.problems.length) return { payload: null, problems: checked.problems };
  return { payload: checked.payload, lintIssues: lintPayload(checked.payload) };
}

const problemsOf = (c: Candidate): Problem[] => (c.payload === null ? c.problems : lintProblems(c.lintIssues));
const needsRepair = (c: Candidate) => c.payload === null || c.lintIssues.length > 0;

/** JSON 한 개를 요청하는 LLM 호출 1회(제안·확장소재 초안 공용). 호출 직후(검증 전) 비용 원장(kind 'ads', strict)에 기록한다.
 *  장애(throw)는 503 ads_llm_unavailable(사용량을 모르므로 원장 없음). SDK 재시도는 끈다(중복 과금 방지). */
export async function askJson(
  llm: LlmClient, ownerId: string, body: ChatMessage[], maxTokens = MAX_OUTPUT_TOKENS, clock?: RequestClock,
): Promise<{ text: string; krw: number }> {
  if (!hasLlmTime(clock)) throw timeExhausted();
  const timeout = clock ? Math.min(LLM_TIMEOUT_MS, leftMs(clock)) : LLM_TIMEOUT_MS;
  let response: OpenAI.Chat.Completions.ChatCompletion;
  try {
    response = await llm.chat.completions.create(
      { ...chatParams(PROPOSAL_TASK, { maxOutput: maxTokens, temperature: 0.2 }), messages: body, response_format: { type: "json_object" } },
      // timeout은 응답 헤더까지만 건다(SDK가 헤더 수신 시 타이머 해제) — signal이 본문 읽기까지 끊는다
      { timeout, maxRetries: 0, signal: AbortSignal.timeout(timeout) },
    );
  } catch (error) {
    console.error("[ads] proposal LLM call failed", { type: error instanceof Error ? error.name : "unknown" });
    throw new AdsHttpError("ads_llm_unavailable", "AI 제안 생성을 호출하지 못했습니다. 잠시 후 다시 시도하세요.", 503);
  }
  const usage = response.usage ? toChatUsage(response.usage) : estimateUsage(body);
  const krw = calcChatKrw(usage, PROPOSAL_MODEL);
  await trackCost({ ownerId, kind: "ads", tokensIn: usage.prompt_tokens, tokensOut: usage.completion_tokens, krw }, { strict: true });
  const content = response.choices?.[0]?.message?.content;
  return { text: typeof content === "string" ? content : "", krw };
}

export async function generateProposal(input: GenerateInput, llm: LlmClient): Promise<GenerateResult> {
  const stats = input.stats.slice(0, MAX_PROMPT_KEYWORDS);
  const messages = buildProposalMessages({ ...input, stats });
  let costKrw = 0;
  const ask = async (body: ChatMessage[]): Promise<string> => {
    const r = await askJson(llm, input.ownerId, body, MAX_OUTPUT_TOKENS, input.clock);
    costKrw += r.krw;
    return r.text;
  };

  let text = await ask(messages);
  let candidate = evaluate(text, input, stats);
  for (let repairs = 0; needsRepair(candidate) && repairs < MAX_REPAIR_CALLS; repairs++) {
    if (!hasLlmTime(input.clock)) { // 교정할 시간이 없다: 형태가 유효하면 남은 린트 위반과 함께 쓴다(승인은 위반 0일 때만)
      if (candidate.payload === null) throw timeExhausted();
      break;
    }
    try {
      text = await ask(repairMessages(messages, text, problemsOf(candidate)));
    } catch (error) {
      if (candidate.payload !== null && isLlmFailure(error)) break; // 교정 실패(장애·시간 초과): 형태가 유효한 첫 답을 쓴다
      throw error;
    }
    const retry = evaluate(text, input, stats);
    if (retry.payload === null && candidate.payload !== null) break; // 형태가 유효한 첫 답을 남은 린트 위반과 함께 쓴다
    candidate = retry;
  }
  if (candidate.payload === null)
    throw new AdsHttpError("ads_proposal_invalid", "AI가 규칙에 맞는 제안을 만들지 못했습니다. 다시 시도하거나 씨앗 키워드를 바꿔 보세요.", 502);
  return { payload: candidate.payload, lintIssues: candidate.lintIssues, costKrw, sourceKeywords: [...stats] };
}
