// lib/topics/recommendation-keywords.ts — 주제 추천에 저장한 실측 검색어(factors.seo.keyword)를 초안 생성에 넘긴다(자동 생성 경로).
// 사람이 고르는 경로(TopicSuggestionModal → GenerateForm)는 같은 값을 search_keyword 로 보낸다.
import { prisma } from '@/lib/prisma';

export async function recommendationSearchKeyword(ownerId: string, recommendationId: string | null): Promise<string | undefined> {
  if (!recommendationId) return undefined;
  const row = await prisma.topicRecommendation.findFirst({ where: { id: recommendationId, ownerId }, select: { factors: true } });
  const keyword = (row?.factors as { seo?: { keyword?: unknown } } | null)?.seo?.keyword;
  return typeof keyword === 'string' && keyword.trim() ? keyword.trim().slice(0, 50) : undefined;
}
