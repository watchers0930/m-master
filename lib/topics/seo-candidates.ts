// lib/topics/seo-candidates.ts — 실검색어 주제 후보(검색량 근거). 범위 = 도메인의 가장 최근 '주제 키워드' 진단이 갱신한 검색어.
// 주제 키워드 없이 돌린 진단은 첫 화면 기준이라 'AI어시스턴트' 같은 무관 키워드가 섞인다(11-26 실측) → 주제 키워드 진단만 쓴다.
// 12-10 운영 기준: 12-04 진단이 갱신한 검색량 30 이상 46개 전부 전세·근저당·등기 실검색어.
import { prisma } from '@/lib/prisma';
import type { Candidate } from './candidates';
import { seedKeywordScope } from '@/lib/seo/seed-scope';
import type { Config } from '@/lib/seo/plan';

const MIN_VOLUME = 30;
const MAX_CANDIDATES = 10;

export async function seoKeywordCandidates(ownerId: string, domainId: string | null): Promise<Candidate[]> {
  if (!domainId) return [];
  const audits = await prisma.seoAudit.findMany({
    where: { domainId, domain: { ownerId }, status: { in: ['completed', 'partial'] } },
    orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, frozenConfig: true },
  });
  const audit = audits.find(a => {
    const keywords = (a.frozenConfig as { keywords?: unknown } | null)?.keywords;
    return Array.isArray(keywords) && keywords.length > 0;
  });
  if (!audit) return [];
  // 구글 행은 기존 규칙(seed-scope.ts)대로 이번 진단의 키워드 발견 결과에 든 것만 — 같은 진단의 Labs 순위 행도 lastAuditId 가
  // 찍히므로 그대로 두면 예전 무관 키워드가 섞인다(반증 검토 M4). 네이버 행은 주제 키워드 + 이번 발견 키워드로만 조회한
  // 결과(네이버 연관 검색어 포함)라 범위 안이다(metric-scheduling.ts naverVolumeTargets).
  const googleScope = await seedKeywordScope(prisma, audit.id, audit.frozenConfig as unknown as Config);
  const rows = await prisma.seoKeyword.findMany({
    where: { domainId, lastAuditId: audit.id, reservationOnly: false, searchVolume: { gte: MIN_VOLUME },
      OR: [{ engine: 'naver' }, { engine: 'google', ...googleScope }] },
    orderBy: { searchVolume: 'desc' }, take: 100, select: { keyword: true, engine: true, searchVolume: true },
  });
  // 띄어쓰기만 다른 변형(근저당확인 / 근저당 확인)은 하나로: 검색어는 검색량이 가장 큰 형태, 주제 글은 띄어 쓴 형태가 있으면 그것.
  const groups = new Map<string, { keyword: string; engine: string; volume: number; spaced: string | null }>();
  for (const r of rows) {
    const key = r.keyword.replace(/\s+/g, '').toLowerCase();
    const volume = r.searchVolume ?? 0;
    const g = groups.get(key);
    const spaced = /\s/.test(r.keyword.trim()) ? r.keyword.trim() : null;
    if (!g) groups.set(key, { keyword: r.keyword.trim(), engine: r.engine, volume, spaced });
    else {
      if (volume > g.volume) Object.assign(g, { keyword: r.keyword.trim(), engine: r.engine, volume });
      g.spaced ??= spaced;
    }
  }
  return [...groups.values()].sort((a, b) => b.volume - a.volume).slice(0, MAX_CANDIDATES).map(g => ({
    topic: (g.spaced ?? g.keyword).slice(0, 80),
    signal: 'seo_keyword' as const,
    weight: g.volume >= 1000 ? 9 : g.volume >= 300 ? 8 : 7,
    seo: { keyword: g.keyword, searchVolume: g.volume, engine: g.engine === 'google' ? 'google' : 'naver', auditId: audit.id },
  }));
}
