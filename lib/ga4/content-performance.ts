import { UTM_INTRODUCED_ON } from '@/lib/utm';
import { kstDate } from '@/lib/ads/alerts';
import { prisma } from '@/lib/prisma';
import { extractPath, InvalidUrlError } from '@/lib/ab-test/url-utils';
import { fetchMultiplePathMetrics, fetchMultiplePathSessionsByNaver, type PathMetrics } from '@/lib/ga4/visitors';
import { scopedBlock } from '@/lib/ga4/api';
import type { ScopeResult } from '@/lib/ga4/scope';
import type { Channel } from '@/types/db';
import type { Ga4Block } from '@/types/ga4';
function httpUrl(value: string | null): string | null {
  if (!value) return null;
  try { const u = new URL(value); return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null; } catch { return null; }
}
export interface ContentPerformanceRow {
  content_id: string;
  title: string;
  channel: Channel;
  published_at: string | null;
  created_at: string;
  measurement: 'measurable' | 'before_utm' | 'publish_date_unknown' | 'not_linked' | null;
  external_url: string | null;
  page_path: string | null;
  metrics: PathMetrics | null;
  naver_sessions: number | null;
}

/** 응답 계약 단일 출처 — 클라이언트(lib/api/ga4-analytics.ts)가 type-only 로 재사용한다. */
export interface ContentPerformanceResponse {
  data: ContentPerformanceRow[];
  period: { from: string; to: string; days: number };
  /** 경로별 GA4 지표 블록 */
  ga4: Ga4Block<Record<string, PathMetrics>>;
  /** 경로별 네이버 유입 세션 블록 — ga4 와 독립 조회라 따로 실패할 수 있다 */
  naver: Ga4Block<Record<string, number>>;
  ga4_fallback: boolean;
  error: string | null;
}

export async function contentPerformance(ownerId: string, days: number, scope: ScopeResult): Promise<ContentPerformanceResponse> {
  const now = new Date(), from = new Date(Date.now() - days * 86400000);
  const period = { from: from.toISOString().slice(0,10), to: now.toISOString().slice(0,10), days };
    // content 테이블 기준으로 published 콘텐츠 조회 + schedule_slots JOIN
    const contents = await prisma.content.findMany({
      where: {
        ownerId,
        status: 'published',
        createdAt: { gte: new Date(`${period.from}T00:00:00Z`) },
      },
      select: {
        id: true,
        topic: true,
        channel: true,
        createdAt: true,
        scheduleSlots: {
          where: { status: 'published' },
          select: { publishedAt: true, externalUrl: true, targetName: true },
          orderBy: { publishedAt: 'desc' },
          take: 1,
        },
      },
      orderBy: { createdAt: 'desc' }, take: 100,
    });

    // 주소가 있는 최신 발행 기록은 따로 1회 조회(콘텐츠당 1건, distinct) — 최신 발행에 주소가 없어도 예전 주소의 지표를 잃지 않는다
    const linked = contents.length ? await prisma.scheduleSlot.findMany({
      where: { contentId: { in: contents.map(c => c.id) }, status: 'published', externalUrl: { not: null } },
      select: { contentId: true, publishedAt: true, externalUrl: true, targetName: true },
      orderBy: [{ contentId: 'asc' }, { publishedAt: 'desc' }], distinct: ['contentId'],
    }) : [];
    const linkedBy = new Map(linked.map(s => [s.contentId, s]));

    const rows: Array<Omit<ContentPerformanceRow, 'metrics' | 'naver_sessions'>> = [];
    for (const content of contents) {
      const slot = linkedBy.get(content.id) ?? content.scheduleSlots[0];
      const externalUrl = slot?.externalUrl ?? null;
      let pagePath: string | null = null;

      if (externalUrl) {
        try {
          // extractPath 먼저 — http(s) 절대 주소만 통과시킨다(카페 주소 이름만 저장된 옛 기록에서 new URL TypeError → 화면 전체 500이던 결함, 12-21).
          const path = extractPath(externalUrl);
          pagePath = scope.ok && new URL(externalUrl).hostname.toLowerCase() === scope.scope.host ? path : null;
        } catch (error) {
          if (!(error instanceof InvalidUrlError)) throw error;
        }
      }

      rows.push({
        content_id: content.id,
        title: content.topic ?? '(untitled)',
        channel: content.channel as Channel,
        published_at: slot?.publishedAt?.toISOString() ?? null,
        created_at: content.createdAt.toISOString(),
        measurement: !scope.ok ? null : pagePath ? 'measurable' : !slot?.publishedAt ? 'publish_date_unknown' : content.channel === 'blog' && kstDate(slot.publishedAt) < UTM_INTRODUCED_ON ? 'before_utm' : 'not_linked',
        external_url: httpUrl(externalUrl), // 링크로 쓰는 값 — http(s)만(옛 기록의 이름·위험 주소는 링크로 내보내지 않는다)
        page_path: pagePath,
      });
    }


  const paths = [...new Set(rows.map(r => r.page_path).filter((p): p is string => !!p))];
  const [ga4, naver] = await Promise.all([
    scopedBlock(scope, s => fetchMultiplePathMetrics(paths, from, now, s)),
    scopedBlock(scope, s => fetchMultiplePathSessionsByNaver(paths, from, now, s)),
  ]);
  return { data: rows.map(row => ({ ...row,
    metrics: row.page_path && ga4.state === 'ok' ? ga4.data[row.page_path] ?? null : null,
    naver_sessions: row.page_path && naver.state === 'ok' ? naver.data[row.page_path] ?? null : null,
  })), period, ga4, naver, ga4_fallback: ga4.state !== 'ok', error: null };
}
