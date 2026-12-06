// scripts/naver-blog/account.ts — 로그인한 네이버 블로그 계정 대조 (12-06 codex 9차 MED, 대장 결정)
//
// 글쓰기 진입(GoBlogWrite.naver)은 세션에 로그인된 계정이 누구든 그 계정의 블로그에 쓴다. 세션 파일이 다른 계정으로
// 갱신되면 엉뚱한 블로그에 공개 게시된다. 게시 전에는 '내 블로그' 이동 주소로, 게시 후에는 결과 주소로 블로그 ID 를 대조한다.
// 읽을 수 없으면 게시하지 않는다(닫힌 쪽). 기대 ID 는 저장소 변수 NAVER_BLOG_ID(7월 게시 29건 주소가 모두 같은 ID — 12-06 운영 DB 확인).
import type { Page } from 'playwright';

/** 게시 후 결과 주소가 다른 블로그였다 — 이미 게시됐을 수 있으므로 'unknown' 으로 보고한다. */
export class AccountMismatch extends Error {
  constructor() { super('게시된 블로그가 설정한 블로그와 다름'); this.name = 'AccountMismatch'; }
}

const ID = /^[A-Za-z0-9_-]{2,40}$/;
/** blog.naver.com 주소에서 블로그 ID: /<id>/<글번호>·/<id>?Redirect=…·?blogId=<id> 형태. 페이지 이름(*.naver)은 ID 가 아니다. */
export function blogIdFromUrl(raw: string): string | null {
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (!['blog.naver.com', 'm.blog.naver.com'].includes(url.hostname)) return null;
  const first = url.pathname.split('/').filter(Boolean)[0] ?? '';
  const path = ID.test(first) && !first.includes('.') ? first.toLowerCase() : null;
  const param = url.searchParams.get('blogId');
  const query = param === null ? null : ID.test(param) ? param.toLowerCase() : '';
  if (query === '') return null; // 형식이 틀린 blogId
  // 경로와 쿼리가 서로 다른 블로그를 가리키면 판정하지 않는다(codex 12차 B — /other/1?blogId=me 를 me 로 읽던 모호성)
  if (path && query && path !== query) return null;
  return path ?? query;
}

/** 로그인된 계정의 블로그 ID — '내 블로그'는 로그인 계정의 블로그 주소로 넘어간다. */
export async function readLoggedInBlogId(page: Page): Promise<string | null> {
  await page.goto('https://blog.naver.com/MyBlog.naver', { waitUntil: 'load', timeout: 20000 });
  await page.waitForTimeout(1500);
  return blogIdFromUrl(page.url());
}
