// lib/publish/blog-url.ts — 네이버 블로그 글 주소 해석(순수 함수). 게시 완료 기록(blog-manual.ts)이 쓴다.
const BLOG_ID = /^[A-Za-z0-9_-]{2,40}$/;
const LOG_NO = /^\d{9,15}$/;

/** 블로그 글 주소 → { blogId, logNo, url(표준형) }. 형식이 아니면 null.
 *  받는 형태: blog.naver.com/<id>/<글번호>, m.blog.naver.com/<id>/<글번호>, (m.)blog.naver.com/PostView.naver?blogId=&logNo= */
export function parseBlogPostUrl(raw: string): { blogId: string; logNo: string; url: string } | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (!['blog.naver.com', 'm.blog.naver.com'].includes(u.hostname)) return null;
  const parts = u.pathname.split('/').filter(Boolean);
  let blogId: string | null = null;
  let logNo: string | null = null;
  if (parts.length === 2 && !parts[0].includes('.')) [blogId, logNo] = parts;
  else if (parts.length === 1 && /^PostView\.naver$/i.test(parts[0])) {
    blogId = u.searchParams.get('blogId');
    logNo = u.searchParams.get('logNo');
  }
  if (!blogId || !logNo || !BLOG_ID.test(blogId) || !LOG_NO.test(logNo)) return null;
  const id = blogId.toLowerCase();
  return { blogId: id, logNo, url: `https://blog.naver.com/${id}/${logNo}` };
}
