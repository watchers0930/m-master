// 블로그 게시 완료 기록 — 대장이 'HTML 다운로드' 파일로 네이버 블로그에 직접 올린 뒤 글 주소를 입력한다. 잘못 기록하면 취소한다.
// 주소 형식·중복·승인·이미 게시 여부는 서버(lib/publish/blog-manual.ts)가 최종 판정한다.
'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { recordBlogPublished, undoBlogPublished, ContentApiError } from '@/lib/api/content';
import { refreshContent } from '@/hooks/useContentDetail';
import type { ContentDetail } from '@/types/content-review';

const ERROR_TEXT: Record<string, string> = {
  invalid_blog_url: '네이버 블로그 글 주소 형식이 아닙니다. 예: https://blog.naver.com/아이디/글번호',
  url_already_recorded: '이미 다른 콘텐츠에 기록된 글 주소입니다.',
  already_published: '이미 게시 완료로 기록된 글입니다.',
  not_approved: '승인된 글만 기록할 수 있습니다.',
  rejected: '반려된 글은 기록할 수 없습니다.',
  channel_mismatch: '블로그 콘텐츠만 기록할 수 있습니다.',
  publish_in_progress: '다른 기록이 진행 중입니다. 잠시 후 다시 시도하세요.',
  not_manual_record: '손으로 기록한 게시만 취소할 수 있습니다.',
  forbidden_origin: '허용되지 않은 요청입니다. 페이지를 새로고침한 뒤 다시 시도하세요.',
};
const errText = (err: unknown) =>
  err instanceof ContentApiError ? ERROR_TEXT[err.code] ?? err.message : '처리하지 못했습니다. 잠시 후 다시 시도하세요.';

const box = { display: 'flex', flexDirection: 'column' as const, gap: 6, padding: '10px 16px', borderTop: '1px solid var(--border)', background: 'var(--surface)' };
const btn = (active: boolean, color: string) => ({
  padding: '7px 14px', borderRadius: 6, border: `1px solid ${color}`, fontSize: 12, fontWeight: 600, fontFamily: 'inherit',
  background: active ? color : 'var(--n100)', color: active ? '#fff' : 'var(--sub)', cursor: active ? 'pointer' : 'not-allowed',
});

export default function BlogPublishedRecord({ content }: { content: ContentDetail }) {
  const qc = useQueryClient();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);

  if (content.channel !== 'blog') return null;
  const published = content.status === 'published';
  if (!published && content.review_status !== 'approved') return null;

  const run = async (work: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    setNote(null);
    try { setNote({ text: await work(), error: false }); }
    catch (err) { setNote({ text: errText(err), error: true }); }
    finally { setBusy(false); await refreshContent(qc, content.id); }
  };
  const submit = () => run(async () => {
    const r = await recordBlogPublished(content.id, url.trim());
    setUrl('');
    return `게시 완료로 기록했습니다: ${r.url}`;
  });
  const undo = () => {
    if (!window.confirm('이 글의 블로그 게시 기록을 취소할까요? 상태가 승인(미게시)으로 돌아갑니다. 네이버 블로그 글 자체는 지워지지 않습니다.')) return;
    void run(async () => { await undoBlogPublished(content.id); return '게시 기록을 취소했습니다.'; });
  };

  return (
    <div style={box}>
      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)' }}>블로그 게시 완료 기록</span>
      {published ? (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={{ flex: 1, fontSize: 12, color: 'var(--sub)' }}>게시됨으로 기록된 글입니다.</span>
          <button type="button" onClick={undo} disabled={busy} style={btn(!busy, 'var(--red-600, #dc2626)')}>
            {busy ? '처리 중…' : '기록 취소'}
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            aria-label="게시된 블로그 글 주소"
            type="url"
            inputMode="url"
            placeholder="https://blog.naver.com/아이디/글번호"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && url.trim()) void submit(); }}
            disabled={busy}
            style={{ flex: 1, minWidth: 0, fontSize: 12, padding: '7px 10px', border: '1px solid var(--border)', borderRadius: 6, fontFamily: 'inherit' }}
          />
          <button type="button" onClick={() => void submit()} disabled={busy || !url.trim()} style={btn(!busy && !!url.trim(), 'var(--green-600, #16a34a)')}>
            {busy ? '기록 중…' : '게시 완료'}
          </button>
        </div>
      )}
      <span style={{ fontSize: 11, color: note?.error ? '#dc2626' : 'var(--sub)' }}>
        {note?.text ?? (published ? '잘못 기록했다면 취소한 뒤 맞는 글 주소로 다시 기록하세요.'
          : "'HTML 다운로드' 파일로 블로그에 올린 뒤, 게시된 글 주소를 넣어 주세요. 기록하면 '게시됨'으로 바뀝니다.")}
      </span>
    </div>
  );
}
