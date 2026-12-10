// hooks/useLegalReview.ts — 검토 화면의 법률 대조. 저장된 결과가 있으면 그대로 쓰고, 없으면 검토 대기 글에서만 자동으로 한 번 요청한다
// (다른 상태는 버튼으로 — 승인·발행된 옛 글마다 AI 를 부르지 않게). 같은 글을 다른 화면이 대조 중이면(409) 잠시 뒤 다시 묻는다.
// 저장된 결과는 서버가 대조 입력(문장·사실표·모델) 해시로 판본을 맞춘다. 본문이 바뀌면 fact_check 가 새로 만들어져 결과가 사라진다.
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ContentApiError, reviewLegalClaims } from '@/lib/api/content';
import type { FactCheckResult, LegalReview } from '@/types/content-fact-check';

export type LegalReviewState =
  | { state: 'none' }                       // 법률 문장 없음 · 대조 대상 아님
  | { state: 'idle' }                       // 버튼으로 실행
  | { state: 'running' }
  | { state: 'done'; review: LegalReview }
  | { state: 'error'; message: string };

const POLL_MS = 15_000;
const POLL_MAX = 8;

export function useLegalReview(contentId: string, fc: FactCheckResult | null | undefined, autoRun: boolean) {
  const claims = Array.isArray(fc?.legal_claims) ? fc.legal_claims : [];
  // 대조 대상 = 이 문장 목록. 본문이 바뀌면 열쇠가 바뀌어 이전 결과·오류를 보이지 않는다.
  const key = `${contentId}:${claims.map((c) => c.sentence).join('\u0001')}`;
  const saved = fc?.legal_review ?? null;
  const [result, setResult] = useState<{ key: string; view: LegalReviewState } | null>(null);
  const requested = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const run = useCallback(async (attempt = 0) => {
    requested.current = key;
    // 늦게 도착한 이전 열쇠의 응답이 지금 화면을 덮지 않게
    const set = (view: LegalReviewState) => { if (requested.current === key) setResult({ key, view }); };
    set({ state: 'running' });
    try {
      const review = await reviewLegalClaims(contentId);
      set(review ? { state: 'done', review } : { state: 'none' });
    } catch (e) {
      if (e instanceof ContentApiError && e.code === 'legal_review_in_progress' && attempt < POLL_MAX) {
        timer.current = setTimeout(() => { if (requested.current === key) void run(attempt + 1); }, POLL_MS);
        return;
      }
      set({ state: 'error', message: e instanceof Error ? e.message : '법률 대조를 하지 못했습니다.' });
    }
  }, [contentId, key]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  useEffect(() => {
    if (!claims.length || saved || !autoRun || requested.current === key) return;
    void run();
  }, [claims.length, saved, autoRun, key, run]);

  const view: LegalReviewState = !claims.length ? { state: 'none' }
    : saved ? { state: 'done', review: saved }
    : result?.key === key ? result.view
    : autoRun ? { state: 'running' } : { state: 'idle' };
  return { view, run: () => void run() };
}
