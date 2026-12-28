// app/(dashboard)/visibility/components/NextAction.tsx
// 규칙으로 고른 할 일 하나. 문장은 서버가 정하고, 블로그 글 제안일 때만 주제를 채운 작성 화면으로 잇는다.
import Link from 'next/link';
import type { NextAction as Action } from '@/types/visibility-overview';

export function NextAction({ action }: { action: Action }) {
  return (
    <section className="card" aria-labelledby="vis-action" style={{ padding: 16, gap: 10 }}>
      <h2 id="vis-action" style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>할 일</h2>
      <p style={{ fontSize: 13, color: 'var(--text)', lineHeight: 1.7, overflowWrap: 'anywhere' }}>{action.sentence}</p>
      {action.code === 'write_blog' && action.question && (
        <Link href={`/content/create?topic=${encodeURIComponent(action.question.query)}`} className="btn btn-primary" style={{ alignSelf: 'flex-start' }}>
          이 주제로 글 작성
        </Link>
      )}
    </section>
  );
}
