import { buildUserPrompt } from '@/lib/claude/fact-policy';
import { checkContentFacts, isBrandVoiceChannel } from '@/lib/content/fact-check';
import { persistGeneratedContent, recordGenerationCosts, type GenerationCost, type RecordedCost } from '@/lib/content/persist-generated';
import { ensureBrandLink } from '@/lib/content/brand-link';
// lib/ab-test/generate-pair.ts — A/B 변형 동시 생성 + 롤백
// GPT-4o 비스트리밍 호출

import {
  buildSystemPrompt,
  calcChatKrw,
  getClient,
  reviewContent,
  toChatUsage,
  type ChatUsage,
} from '@/lib/claude/chat';
import { AI_TASKS, assertCompleteDraft, chatParams, LONG_CALL_OPTIONS } from '@/lib/openai/models';
import { calcHaikuKrw, translateImagePrompts } from '@/lib/claude/translate';
import { extractImagePrompts, searchMany } from '@/lib/unsplash/search';
import { calcEmbeddingKrw } from '@/lib/openai/embedding';
import { buildRagContext, retrieveTopK, hasIndexedDocs } from '@/lib/rag/retriever';
import { prisma } from '@/lib/prisma';
import type {
  Channel,
  ContentScores,
} from '@/types/db';
import { getVariantSeed, type AbVariantKey } from './prompts';

export interface GeneratePairOptions {
  ownerId: string;
  topic: string;
  channel: Channel;
  tone?: string | null;
  keywords?: string[];
}

export interface VariantGenerated {
  contentId: string;
  textBody: string;
  imageUrl: string | null;
  scores: ContentScores;
  costKrw: number;
}

const EMPTY_SCORES: ContentScores = {
  seo: 0,
  readability: 0,
  brand: 0,
  legal: 0,
  avg: 0,
};

interface SettingsLite {
  brand_guide: Record<string, unknown>;
  prompt_templates: Record<string, string>;
}

async function loadSettings(ownerId: string): Promise<SettingsLite> {
  const settings = await prisma.setting.findUnique({
    where: { ownerId },
    select: { brandGuide: true, promptTemplates: true },
  });
  return {
    brand_guide: (settings?.brandGuide ?? {}) as Record<string, unknown>,
    prompt_templates: (settings?.promptTemplates ?? {}) as Record<string, string>,
  };
}

async function buildRag(opts: GeneratePairOptions): Promise<{ ragContext: string; embeddingTokens: number }> {
  if (!(await hasIndexedDocs(opts.ownerId))) return { ragContext: '', embeddingTokens: 0 };
  const ragQuery = [opts.topic, ...(opts.keywords ?? [])].join(' ');
  try {
    const { chunks, queryTokens } = await retrieveTopK({ query: ragQuery, ownerId: opts.ownerId, k: 5 });
    return {
      ragContext: buildRagContext(chunks),
      embeddingTokens: queryTokens,
    };
  } catch (err) {
    console.warn('[ab-test/generate-pair] RAG 실패 (무시):', err);
    return { ragContext: '', embeddingTokens: 0 };
  }
}

async function generateOneVariant(
  variantKey: AbVariantKey,
  opts: GeneratePairOptions,
  settings: SettingsLite,
  ragContext: string,
  embeddingTokens: number,
): Promise<VariantGenerated> {
  const seed = getVariantSeed(variantKey);
  const channelTemplate = settings.prompt_templates[opts.channel];
  const systemPromptBase = buildSystemPrompt(
    opts.channel,
    settings.brand_guide,
    channelTemplate,
    opts.tone ?? undefined,
  );
  // 변형 지시는 시스템 프롬프트 끝에 append
  const systemPrompt = `${systemPromptBase}\n\n---\n${seed.directive}`;

  const userPrompt = buildUserPrompt({ topic: opts.topic, channel: opts.channel, keywords: opts.keywords, ragContext })
    + `\nA/B 테스트 변형 ${variantKey.toUpperCase()}의 지시를 준수하세요.`;

  // 1) 원고 비스트리밍 호출(analysis — lib/openai/models.ts)
  const client = getClient();
  const completion = await client.chat.completions.create({
    ...chatParams('analysis', { maxOutput: 5000 }),
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
  }, LONG_CALL_OPTIONS);

  const raw = completion.choices[0]?.message?.content ?? '';
  const usage: ChatUsage = toChatUsage(completion.usage);
  const chatKrw = calcChatKrw(usage, AI_TASKS.analysis.model);
  // 유료 응답 직후 원장 기록(일반 생성 경로와 같은 방식) — 잘린·빈 원고로 실패하거나 뒤 단계에서 죽어도 비용이 남는다.
  const recordedChat = await recordGenerationCosts(opts.ownerId, [{ kind:'chat',tokensIn:usage.prompt_tokens,tokensOut:usage.completion_tokens,krw:chatKrw }]);
  if (!raw) throw new Error(`variant ${variantKey} 텍스트 빈 응답`);
  assertCompleteDraft(completion.choices[0]?.finish_reason, raw);
  // 자사 링크 보정 (자리표시·누락 → 설정의 실제 주소) — 일반 생성 경로와 동일
  const text = ensureBrandLink(raw, settings.brand_guide, opts.channel);

  // 2~3) 검수 + 본문 이미지 병렬 실행
  const [reviewSettled, bodyImgsSettled] = await Promise.allSettled([
    reviewContent(text, opts.channel),
    (async () => {
      const koreanPrompts = extractImagePrompts(text);
      if (koreanPrompts.length === 0) return { urls: [] as string[], krw: 0 };
      const { queries, usage: trUsage } = await translateImagePrompts(koreanPrompts);
      const krw = calcHaikuKrw(trUsage);
      const found = await searchMany(queries);
      return { urls: found.map((u) => u ?? ''), krw };
    })(),
  ]);

  let scores: ContentScores = EMPTY_SCORES;
  if (reviewSettled.status === 'fulfilled') {
    const r = reviewSettled.value;
    scores = { seo: r.seo, readability: r.readability, brand: r.brand, legal: r.legal, avg: r.avg };
  } else {
    console.warn(`[ab-test/generate-pair] variant ${variantKey} 검수 실패 (무시):`, reviewSettled.reason);
  }

  // AI 썸네일은 만들지 않는다(12-14): gpt-image 는 주소를 주지 않고 옛 DALL-E 주소는 60분 뒤 만료됐다. 게시 경로(블로그 HTML·카페)는
  // 본문 사진을 쓰므로 대표 이미지는 첫 본문 사진으로 대신한다(payload.ts 폴백).
  const imageUrl: string | null = null;

  let bodyImageUrls: string[] = [];
  let translateKrw = 0;
  if (bodyImgsSettled.status === 'fulfilled') {
    bodyImageUrls = bodyImgsSettled.value.urls;
    translateKrw = bodyImgsSettled.value.krw;
  } else {
    console.warn(`[ab-test/generate-pair] variant ${variantKey} 본문 이미지 처리 실패 (무시):`, bodyImgsSettled.reason);
  }

  // Shared RAG usage is settled once with variant A.
  const totalKrw = chatKrw + translateKrw;

  // 5) contents insert (prisma — owner_id 명시)
  const costs: (GenerationCost | RecordedCost)[] = [...recordedChat];
  if (translateKrw > 0) costs.push({ kind:'chat',tokensIn:0,tokensOut:0,krw:translateKrw });
  if (variantKey === 'a' && embeddingTokens > 0) costs.push({ kind:'embedding',tokensIn:embeddingTokens,tokensOut:0,krw:calcEmbeddingKrw(embeddingTokens) });
  const contentData = await persistGeneratedContent({ origin: 'manual',
      factCheck: checkContentFacts({ text, evidence: ragContext, brandGuide: settings.brand_guide, topic: opts.topic, keywords: opts.keywords, brandVoice: isBrandVoiceChannel(opts.channel) }),
      ownerId: opts.ownerId,
      channel: opts.channel,
      topic: opts.topic,
      tone: opts.tone ?? null,
      keywords: opts.keywords ?? [],
      textBody: text,
      imageUrl: imageUrl,
      bodyImageUrls: bodyImageUrls,
      scores,
      costKrw: totalKrw,
      status: 'draft',
    }, costs);

  return {
    contentId: contentData.id,
    textBody: text,
    imageUrl,
    scores,
    costKrw: totalKrw,
  };
}

export class GenerateFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GenerateFailedError';
  }
}

// ----------------------------------------------------------------
// 단일 → AB 승격: source 콘텐츠 + 신규 변형 B 1개 생성
// ----------------------------------------------------------------
export interface GenerateVariantBOptions {
  ownerId: string;
  topic: string;
  channel: Channel;
  tone?: string | null;
  keywords?: string[];
}

export async function generateVariantBFromSource(
  options: GenerateVariantBOptions,
): Promise<VariantGenerated> {
  const settings = await loadSettings(options.ownerId);
  const { ragContext, embeddingTokens } = await buildRag(options);
  try {
    return await generateOneVariant('b', options, settings, ragContext, embeddingTokens);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new GenerateFailedError(`variant b 실패: ${msg}`);
  }
}
