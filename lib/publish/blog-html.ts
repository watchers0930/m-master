// lib/publish/blog-html.ts — 블로그 '붙여넣기용 HTML' 파일(콘텐츠 관리 'HTML 다운로드')
// 네이버 블로그는 대장이 직접 게시한다(자동 로그인·게시는 네이버 약관이 금지 — policy.naver.com 이용약관, 12-10 확인).
// 이 파일을 브라우저로 열어 점선 안 본문을 복사 → 블로그 글쓰기에 붙여 넣는다. 본문 변환은 naver-blog-html.ts 하나만 쓴다.

import { prisma } from '@/lib/prisma';
import { extractBodyTags, markdownToBlogHtml } from './naver-blog-html';
import { brandSiteUrl } from '@/lib/content/brand-link';
import { siteLinkTagger } from '@/lib/marketing/utm';

/** 블로그에서 사이트로 온 방문을 GA4에서 글 단위로 구분하는 표시(12-16: 블로그 유입이 90일 0건으로만 보이던 측정 공백).
 *  자사 도메인 링크의 주소(href)에만 붙고 보이는 글자·본문 원문(DB)은 그대로다. */
export const BLOG_UTM = { source: 'naver_blog', medium: 'content', campaign: 'minteq' } as const;

function toSlug(topic: string): string {
  return topic
    .toLowerCase()
    .replace(/[^\w가-힣\s-]/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 60);
}

function formatDate(date: Date): string {
  const kst = new Date(date.getTime() + 9 * 3600000);
  return kst.toISOString().slice(0, 10).replace(/-/g, '');
}

function escHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 태그 후보: 키워드 중 2자 이상·문장부호로 끝나지 않는 것만, 공백 제거·중복 제거, 최대 10개(네이버 태그 칸 기준). */
export function tagCandidates(keywords: string[]): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const k of keywords) {
    const tag = k.replace(/^#/, '').replace(/\s+/g, '').trim();
    if (tag.length < 2 || /[:;,.!?]$/.test(tag) || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length === 10) break;
  }
  return tags;
}

/** 제목의 낱말 하나와 같은 키워드(생성기가 제목을 쪼개 넣은 조각)는 뒤로 보낸다. 나머지 순서는 그대로.
 *  맨 앞 키워드(실측 검색어 자리, lib/content/search-keyword.ts)와 제목이 낱말 하나뿐인 경우(검색어가 곧 제목)는 옮기지 않는다(반증 검토 M1). */
export function orderKeywords(keywords: string[], topic: string): string[] {
  const clean = (w: string) => w.replace(/[^\p{L}\p{N}]/gu, '');
  const words = topic.split(/\s+/).map(clean).filter(Boolean);
  if (words.length < 2 || keywords.length < 2) return keywords;
  const set = new Set(words);
  const [first, ...rest] = keywords;
  const isTitleWord = (k: string) => set.has(clean(k));
  return [first, ...rest.filter(k => !isTitleWord(k)), ...rest.filter(isTitleWord)];
}

export interface BlogHtmlResult {
  html: string;
  filename: string;
}

/** 호출부(다운로드 라우트)가 소유권을 확인한 뒤 부른다. */
export async function generateBlogHtml(contentId: string): Promise<BlogHtmlResult> {
  const content = await prisma.content.findUnique({
    where: { id: contentId },
    select: { topic: true, textBody: true, bodyImageUrls: true, keywords: true, channel: true, ownerId: true },
  });
  if (!content || content.channel !== 'blog') {
    throw new Error(`content 조회 실패: id=${contentId}, channel=blog`);
  }

  const filename = `blog_${formatDate(new Date())}_${toSlug(content.topic)}.html`;
  const title = escHtml(content.topic);
  // 글과 함께 만든 본문 태그 줄 → 키워드 → 제목을 낱말로 쪼갠 조각(운영 12-10 실측: '#집주인 #세금 #체납…'이 앞에 오던 문제) 순
  const tags = tagCandidates([...extractBodyTags(content.textBody ?? ''), ...orderKeywords((content.keywords as string[]) ?? [], content.topic)]).map(escHtml);
  const settings = await prisma.setting.findUnique({ where: { ownerId: content.ownerId }, select: { brandGuide: true } });
  const site = brandSiteUrl((settings?.brandGuide ?? {}) as Record<string, unknown>);
  const bodyHtml = markdownToBlogHtml(content.textBody ?? '', (content.bodyImageUrls as string[]) ?? [], siteLinkTagger(site, { ...BLOG_UTM, content: contentId }));

  const html = `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex">
  <title>${title}</title>
  <style>
    body { font-family: 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif; max-width: 800px; margin: 0 auto; padding: 2rem; color: #222; line-height: 1.8; }
    .guide { background: #fff7d6; border: 1px solid #e6c84a; border-radius: 8px; padding: 12px 16px; font-size: 14px; margin-bottom: 24px; }
    .guide ol { margin: 6px 0 0; padding-left: 20px; }
    .copy-title { font-size: 1.5rem; font-weight: 700; margin: 8px 0 16px; }
    .paste { border: 2px dashed #aaa; padding: 16px; }
    h2 { font-size: 1.5rem; margin: 32px 0 12px; } h3 { font-size: 1.15rem; margin: 20px 0 8px; }
    blockquote { border-left: 4px solid #ccc; margin: 16px 0; padding: 4px 16px; color: #444; }
    table { border-collapse: collapse; margin: 16px 0; } th, td { border: 1px solid #ccc; padding: 6px 10px; }
  </style>
</head>
<body>
  <div class="guide">
    <b>네이버 블로그 게시 방법</b>
    <ol>
      <li>아래 제목을 블로그 글쓰기 제목 칸에 붙여 넣기</li>
      <li>점선 안 본문을 마우스로 끌어 선택 → 복사 → 본문에 붙여 넣기(소제목·사진 함께 들어감)</li>
      <li>발행 설정의 태그 칸에 태그 후보 입력: ${tags.length ? tags.map(t => `#${t}`).join(' ') : '(없음)'}</li>
      <li>전체공개로 발행 → 글 주소를 콘텐츠 관리의 '블로그 게시 완료 기록'에 입력</li>
    </ol>
  </div>
  <div class="copy-title">${title}</div>
  <div class="paste">
${bodyHtml}
  </div>
</body>
</html>`;

  return { html, filename };
}
