// lib/topics/recommend.ts — GPT-4o tool_use 추천기 (TOP7 선정)
// 후보 15~20개 -> score(0~100) + tags(s/e/t) + reason 부여

import { z } from 'zod';
import { getClient, toChatUsage, type ChatUsage } from '@/lib/claude/chat';
import { AI_TASKS, chatParams } from '@/lib/openai/models';

/** 주제 추천은 도구 호출 — 비용 계산(lib/topics/service.ts)도 이 모델 단가를 쓴다. */
export const RECOMMEND_MODEL = AI_TASKS.tool.model;
import type { VisibilityGapEvidence } from './visibility-gap';
import type { Candidate, BusinessContext } from './candidates';
import { ensureEvidenceMix } from './mix';

export type TagType = 's' | 'e' | 't'; // s=시즌, e=SEO/경쟁도, t=트렌드

export interface TopicTag {
  label: string;
  type: TagType;
}

export interface RecommendedTopic {
  candidateIndex?: number;
  recommendRank?: number | null;
  factors?: VisibilityGapEvidence;
  rank: number; // 1~7
  topic: string; // 80자 이내
  score: number; // 0~100
  tags: TopicTag[]; // 최대 3개
  reason: string; // 60자 이내
}

export interface RecommendInput {
  monthYmd: string;
  candidates: Candidate[];
  channel: 'blog';
  businessContext?: BusinessContext;
  onUsage?: (usage: ChatUsage) => Promise<void>;
  /** Called synchronously right before the billable request is sent. */
  onDispatch?: () => void;
}

export interface RecommendResult {
  items: RecommendedTopic[];
  usage: ChatUsage;
}

// ----------------------------------------------------------------
// zod 검증 스키마 (서버 최종 검증)
// ----------------------------------------------------------------

const TagSchema = z.object({
  label: z.string().min(1).max(20),
  type: z.enum(['s', 'e', 't']),
});

const ItemSchema = z.object({
  rank: z.number().int().min(1).max(7),
  topic: z.string().min(1).max(80),
  score: z.number().min(0).max(100),
  tags: z.array(TagSchema).max(3).optional().default([]),
  reason: z.string().min(1).max(60),
  candidateIndex: z.number().int().min(1).optional(),
});

const ResponseSchema = z.object({
  items: z.array(ItemSchema),
});

// ----------------------------------------------------------------
// 시스템 프롬프트
// ----------------------------------------------------------------

function buildSystemPrompt(monthYmd: string, biz?: BusinessContext): string {
  const month = parseInt(monthYmd.slice(5, 7), 10);
  const companyName = biz?.companyName || '전문 기업';
  const industry = biz?.industry || '마케팅';
  const servicesList = biz?.services?.length
    ? biz.services.map(s => `- ${s}`).join('\n')
    : '- 전문 서비스 제공';
  const keywordsList = biz?.coreKeywords?.length
    ? biz.coreKeywords.join(', ')
    : '콘텐츠 마케팅, 고객 유치';

  return `당신은 ${companyName}(${industry}) 콘텐츠 전략가입니다.
이번 주는 ${monthYmd} 주차 (${month}월)이며, 채널은 네이버 블로그입니다.
월~일 7일간 매일 1건씩 발행할 토픽을 선정합니다.

[도메인]
${servicesList}

[핵심 키워드]
${keywordsList}

[작업]
주어진 후보 중 이번 주 블로그 발행에 가장 적합한 TOP 7을 선정하고, 각 항목에 score(0~100)와 reason(60자 이내)을 부여합니다.

[판단 근거 — 후보 줄에 적힌 근거만 쓴다]
- 검색량=월간 실검색 수(네이버·구글 키워드 도구 실측). 클수록 유입 기회가 크다
- AI답변미노출=AI 검색 답변(엔진 수)에 우리 브랜드가 안 나온 질문. 개선 기회
- 전략과제=이번 주 컨설팅 우선 과제
- 근거 줄에 없는 시즌·트렌드·경쟁도·검색량을 지어내지 않는다. reason 도 근거 줄에 있는 사실로만 쓴다
- tags 는 서버가 근거로 붙이므로 빈 배열로 둔다

[도메인 다양성 — 반드시 준수]
- 7개 토픽은 가능한 서로 다른 주제에서 선정 (같은 주제 3개 이상 금지)
- 다양한 키워드와 서비스 영역을 골고루 커버

[제약]
- topic: 검색량 후보(seo_keyword)는 검색어로 시작하는 자연스러운 블로그 제목(40자 이내)으로 다듬을 수 있다. 그 밖의 후보는 원문 그대로 쓴다
- reason은 60자 이내, 왜 이번 주 추천인지 1문장
- 최대 7개 선정(후보가 7개 미만이면 전부), rank 1부터, score 내림차순`;
}

// ----------------------------------------------------------------
// 근거: 후보 줄 문구·태그는 서버가 실제 데이터로 만든다(예전엔 AI가 '검색량↑·경쟁도 낮음'을 근거 없이 붙였다 — 11-22 운영 7건)
// ----------------------------------------------------------------

export function evidenceText(c: Candidate): string {
  if (c.seo) return `검색량 월 ${c.seo.searchVolume.toLocaleString('ko-KR')}회(${c.seo.engine === 'naver' ? '네이버' : '구글'} '${c.seo.keyword}')`;
  if (c.signal === 'ai_visibility_gap' && c.factors) return `AI답변미노출(엔진 ${c.factors.validEngineCount}개에서 브랜드 언급 0)`;
  if (c.strategy) return `전략과제 ${c.strategy.priority}`;
  return '없음';
}

export function evidenceTags(c: Candidate | undefined): TopicTag[] {
  if (!c) return [];
  if (c.seo) return [{ label: `검색량 ${c.seo.searchVolume.toLocaleString('ko-KR')}`.slice(0, 20), type: 't' }];
  if (c.signal === 'ai_visibility_gap' && c.factors) return [{ label: 'AI 답변 미노출', type: 'e' }];
  if (c.strategy) return [{ label: '전략 과제', type: 'e' }];
  return [];
}

/** 검색량 후보만 다듬은 제목을 받는다 — 제목이 검색어(띄어쓰기 무시)로 시작할 때. 그 밖은 원문 후보 제목. */
export function boundTopic(c: Candidate, proposed: string): string {
  const t = proposed.trim();
  if (!c.seo || !t || t.length > 80) return c.topic;
  // 띄어쓰기를 건너뛰며 검색어 글자를 앞에서부터 맞춘 뒤, 바로 다음 글자가 경계(공백·문장부호·끝)여야 한다.
  // '근저당 확인 방법'(검색어 근저당확인) 통과 · '근저당권 말소'(검색어 근저당) 거부 — 다른 검색 의도의 제목 차단
  const kw = c.seo.keyword.replace(/\s+/g, '').toLowerCase();
  let i = 0, k = 0;
  while (i < t.length && k < kw.length) {
    if (/\s/.test(t[i])) { i++; continue; }
    if (t[i].toLowerCase() !== kw[k]) return c.topic;
    i++; k++;
  }
  if (k < kw.length) return c.topic;
  return i === t.length || /[\s\p{P}]/u.test(t[i]) ? t : c.topic;
}

// ----------------------------------------------------------------
// 후처리: score 클램프, topic 80자, tags 3개 슬라이스
// ----------------------------------------------------------------

function clamp(n: number, min: number, max: number): number {
  if (Number.isNaN(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function sanitize(items: RecommendedTopic[]): RecommendedTopic[] {
  const sorted = [...items]
    .map(it => ({
      candidateIndex: it.candidateIndex,
      recommendRank: it.rank,
      ...(it.factors ? { factors: it.factors } : {}),
      rank: clamp(Math.floor(it.rank), 1, 7),
      topic: it.topic.slice(0, 80),
      score: clamp(it.score, 0, 100),
      tags: (it.tags ?? []).slice(0, 3).map(t => ({
        label: String(t.label ?? '').slice(0, 20),
        type: (['s', 'e', 't'] as const).includes(t.type) ? t.type : 'e',
      })),
      reason: String(it.reason ?? '').slice(0, 60),
    }))
    .sort((a, b) => b.score - a.score);

  // rank를 score 정렬 결과에 맞게 재부여
  return sorted.slice(0, 7).map((it, idx) => ({ ...it, rank: idx + 1 }));
}

/**
 * Strategy candidates are this week's consulting priorities: the selector may rank them, not drop them.
 * Omitted ones replace the lowest-scored non-strategy picks (selection stays ≤7; integrity of topic text kept).
 */
export function ensureStrategyCandidates(items: RecommendedTopic[], candidates: Candidate[]): RecommendedTopic[] {
  const strategyOf = (it: RecommendedTopic) => candidates[(it.candidateIndex ?? 0) - 1]?.strategy;
  const chosen = new Set(items.map(i => i.candidateIndex));
  const added = candidates.map((c, i) => ({ c, index: i + 1 })).filter(({ c, index }) => c.strategy && !chosen.has(index))
    .map(({ c, index }) => ({ candidateIndex: index, recommendRank: null, factors: c.factors, rank: 0,
      topic: c.topic.slice(0, 80), score: 60 + c.weight, tags: evidenceTags(c), reason: '컨설팅 우선 실행 과제' }));
  if (!added.length) return items;
  // Selected and reinstated strategy topics compete together by priority (P0→P2), so a reinstated P2 never
  // evicts an already-selected P0 (codex review 2026-11-06); the remaining slots keep the best other picks.
  const order = { P0: 0, P1: 1, P2: 2 } as const;
  const strategic = [...items.filter(strategyOf), ...added]
    .sort((a, b) => order[strategyOf(a)!.priority] - order[strategyOf(b)!.priority] || b.score - a.score).slice(0, 7);
  const others = items.filter(i => !strategyOf(i)).sort((a, b) => b.score - a.score).slice(0, 7 - strategic.length);
  return [...strategic, ...others];
}

// 부족 시 후보 weight 상위에서 채움
function fillFromCandidates(
  items: RecommendedTopic[],
  candidates: Candidate[],
): RecommendedTopic[] {
  if (items.length >= 7) return items.slice(0, 7);
  const used = new Set(items.map(i => i.candidateIndex)); // 제목이 아니라 후보 번호로 — 다듬은 제목 때문에 같은 후보가 원문 제목으로 또 들어가던 결함(반증 검토 H1)
  const sortedCands = [...candidates].sort((a, b) => b.weight - a.weight);
  const filled = [...items];
  for (const c of sortedCands) {
    if (filled.length >= 7) break;
    const index = candidates.indexOf(c) + 1;
    if (used.has(index)) continue;
    used.add(index);
    filled.push({
      candidateIndex: index,
      recommendRank: null,
      factors: c.factors,
      rank: filled.length + 1,
      topic: c.topic.slice(0, 80),
      score: 60 + c.weight, // 보정 점수
      tags: evidenceTags(c),
      reason: '근거 후보 자동 보충',
    });
  }
  return filled.slice(0, 7).map((it, idx) => ({ ...it, rank: idx + 1 }));
}

// ----------------------------------------------------------------
// recommendTopFive
// ----------------------------------------------------------------

export async function recommendTopFive(input: RecommendInput): Promise<RecommendResult> {
  const client = getClient();
  const systemPrompt = buildSystemPrompt(input.monthYmd, input.businessContext);

  const userPrompt = [
    `후보 목록 (${input.candidates.length}개):`,
    ...input.candidates.map((c, i) => `${i + 1}. [${c.signal}] ${c.topic} | 근거: ${evidenceText(c)}`),
    '',
    '위 후보에서 TOP 7을 선정하여 submit_recommendations를 호출하세요. 각 항목 candidateIndex에 후보 번호를 반드시 포함하세요. ai_visibility_gap은 관측된 미노출 개선 기회로 우선 고려하되 브랜드 언급을 보장하지 마세요.',
    'strategy 후보는 이번 주 컨설팅 전략의 우선 실행 과제입니다. 모두 TOP 7에 포함하세요(서버도 누락분을 보충합니다).',
  ].join('\n');

  input.onDispatch?.();
  const response = await client.chat.completions.create({
    ...chatParams('tool', { maxOutput: 2048, tools: true }),
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    tools: [{
      type: 'function',
      function: {
        name: 'submit_recommendations',
        description: '이번 주 블로그 추천 토픽 TOP 7을 제출합니다',
        parameters: {
          type: 'object',
          properties: {
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  candidateIndex: { type: 'integer', minimum: 1, maximum: input.candidates.length },
                  rank: { type: 'integer', minimum: 1, maximum: 7 },
                  topic: { type: 'string', maxLength: 80 },
                  score: { type: 'number', minimum: 0, maximum: 100 },
                  tags: {
                    type: 'array',
                    maxItems: 3,
                    items: {
                      type: 'object',
                      properties: {
                        label: { type: 'string' },
                        type: { type: 'string', enum: ['s', 'e', 't'] },
                      },
                      required: ['label', 'type'],
                    },
                  },
                  reason: { type: 'string', maxLength: 60 },
                },
                required: ['candidateIndex', 'rank', 'topic', 'score', 'reason'],
              },
            },
          },
          required: ['items'],
        },
      },
    }],
    tool_choice: { type: 'function', function: { name: 'submit_recommendations' } },
  }, { maxRetries: 0, timeout: 60_000 });
  if (!response.usage || ![response.usage.prompt_tokens, response.usage.completion_tokens].every(n => Number.isSafeInteger(n) && n >= 0)) throw new Error('usage_missing');
  const usage: ChatUsage = toChatUsage(response.usage);
  await input.onUsage?.(usage);

  const toolCall = response.choices[0]?.message?.tool_calls?.[0];
  if (!toolCall || toolCall.type !== 'function') {
    throw new Error('추천 function call 응답 없음');
  }

  let parsedRaw: unknown = {};
  try {
    parsedRaw = JSON.parse(toolCall.function.arguments);
  } catch {
    console.warn('[recommend] function arguments JSON 파싱 실패');
  }

  // zod 검증 — 실패 시 부분만 통과시키고 후처리에서 보정
  const safe = ResponseSchema.safeParse(parsedRaw);
  let items: RecommendedTopic[] = [];
  if (safe.success) {
    items = safe.data.items.map(item => ({ ...item, factors: item.candidateIndex ? input.candidates[item.candidateIndex - 1]?.factors : undefined }));
  } else {
    // 실패 시 raw에서 가능한 항목만 추출
    const rawObj = parsedRaw as { items?: unknown[] };
    const rawItems = Array.isArray(rawObj?.items) ? rawObj.items : [];
    for (const ri of rawItems) {
      const it = ItemSchema.safeParse(ri);
      if (it.success) items.push({ ...it.data, factors: it.data.candidateIndex ? input.candidates[it.data.candidateIndex - 1]?.factors : undefined });
    }
  }

  const seen = new Set<number>();
  items = items.filter(item => {
    const index = item.candidateIndex;
    if (!index || index > input.candidates.length || seen.has(index)) return false;
    seen.add(index); item.topic = boundTopic(input.candidates[index - 1], item.topic);
    return true;
  });
  items = sanitize(items).map(item => ({ ...item, tags: evidenceTags(input.candidates[(item.candidateIndex ?? 0) - 1]) }));
  items = ensureStrategyCandidates(items, input.candidates);
  items = fillFromCandidates(items, input.candidates);
  items = ensureEvidenceMix(items, input.candidates);

  const priority = (item: RecommendedTopic) => {
    const candidate = input.candidates[(item.candidateIndex ?? 1) - 1];
    return candidate.strategy ? { P0:0, P1:1, P2:2 }[candidate.strategy.priority] : 3;
  };
  items.sort((a,b) => priority(a)-priority(b) || b.score-a.score || (a.candidateIndex ?? 0)-(b.candidateIndex ?? 0));
  items = items.map((item,index) => ({ ...item, rank:index+1 }));
  return { items, usage };
}
