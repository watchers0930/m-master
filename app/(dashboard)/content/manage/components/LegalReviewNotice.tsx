// 법률 사실표 대조 결과 — 사실표와 어긋나는 법률 문장과 고친 문장 제안. 표시 전용(승인 가능 여부는 서버가 판정).
// 어긋남이 없어도 '보증'으로 보이지 않게 중립 문구 — AI 대조이고, 문장 단위라 글 전체의 누락은 못 본다.
'use client';

import { useLegalReview } from '@/hooks/useLegalReview';
import type { FactCheckResult } from '@/types/content-fact-check';

const VERDICT_LABEL = { conflict: '사실표와 어긋남', not_covered: '사실표로 확인 불가' } as const;
const small: React.CSSProperties = { fontSize: 11, margin: 0 };
const linkBtn: React.CSSProperties = { background: 'none', border: 'none', padding: 0, fontSize: 11, color: 'var(--blue-500)', cursor: 'pointer', fontFamily: 'inherit' };

export default function LegalReviewNotice({ contentId, factCheck, autoRun }:
  { contentId: string; factCheck: FactCheckResult | null | undefined; autoRun: boolean }) {
  const { view, run } = useLegalReview(contentId, factCheck, autoRun);
  if (view.state === 'none') return null;
  if (view.state === 'idle') {
    return <p style={{ ...small, color: 'var(--sub)' }}>법률 문장을 법률 사실표와 대조하지 않았습니다. <button type="button" onClick={run} style={linkBtn}>대조하기(30초~1분)</button></p>;
  }
  if (view.state === 'running') {
    return <p role="status" style={{ ...small, color: 'var(--sub)' }}>법률 문장을 법률 사실표와 대조하는 중입니다(30초~1분)…</p>;
  }
  if (view.state === 'error') {
    return <p role="alert" style={{ ...small, color: '#b91c1c' }}>{view.message} <button type="button" onClick={run} style={linkBtn}>다시 대조</button></p>;
  }
  const { review } = view;
  if (!review.items.length) {
    return (
      <p style={{ ...small, color: 'var(--sub)' }}>
        법률 사실표 대조(AI): 법률 문장 {review.checked}개에서 사실표와 어긋난 문장을 찾지 못했습니다. 글 전체에서 빠진 조건은 이 대조로 확인되지 않으니 승인 전에 직접 확인하세요.
      </p>
    );
  }
  const conflicts = review.items.filter((it) => it.verdict === 'conflict').length;
  return (
    <div role="alert" style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '8px 10px', borderRadius: 6, border: '1px solid #fecaca', background: '#fef2f2' }}>
      <span style={{ fontSize: 11.5, fontWeight: 700, color: '#b91c1c' }}>
        법률 사실표 대조: 어긋남 {conflicts}건 · 확인 불가 {review.items.length - conflicts}건
        <span style={{ fontWeight: 400, marginLeft: 6, color: 'var(--sub)' }}>— 조문 원문과 대조한 사실표 기준(AI 대조). 고친 문장을 참고해 본문을 수정한 뒤 승인하세요.</span>
      </span>
      <ul style={{ margin: 0, paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {review.items.map((it, i) => (
          <li key={i} style={{ fontSize: 11.5, color: 'var(--text)', lineHeight: 1.5 }}>
            <span style={{ fontSize: 11, color: it.verdict === 'conflict' ? '#b91c1c' : 'var(--amber-700)', marginRight: 6 }}>{VERDICT_LABEL[it.verdict]}</span>
            {it.sentence}
            {it.reason && <span style={{ display: 'block', color: 'var(--sub)' }}>이유: {it.reason}</span>}
            {it.fix && <span style={{ display: 'block', color: 'var(--green-700)' }}>고친 문장: {it.fix}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
