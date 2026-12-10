// lib/content/search-keyword.ts — 실측 검색어(주제 추천의 SEO 근거)를 생성 키워드 맨 앞에 둔다. 자동·수동 생성 경로 공용.
// 검색어는 프롬프트에 '검색어(실측)' 줄로 따로 넘기고(blog-prompt 의 제목·첫 문장 규칙은 그 줄이 있을 때만), 저장 키워드에도 맨 앞에 남긴다.
export function withSearchKeyword(searchKeyword: string | undefined, keywords: string[] = []): string[] {
  const kw = searchKeyword?.trim().slice(0, 50);
  if (!kw) return keywords;
  return [kw, ...keywords.filter(k => k !== kw)].slice(0, 20);
}
