// hooks/useKstToday.ts — 한국 날짜 'YYYY-MM-DD'. 화면을 켜 둔 채 자정을 넘기면 새 날짜로 다시 그린다.
// 절전·백그라운드 탭에서는 타이머가 늦으므로 화면으로 돌아올 때도 다시 확인한다(날짜가 같으면 다시 그리지 않는다).
'use client';

import { useSyncExternalStore } from 'react';
import { formatKstDate } from '@/lib/utils/kst';

const DAY_MS = 86_400_000;
const KST_OFFSET_MS = 9 * 3_600_000;
const MARGIN_MS = 1_000; // 자정 직전에 깨어나거나 서버 시계가 조금 늦은 경우를 피한다

export const kstToday = () => formatKstDate(new Date().toISOString());
export const msToNextKstDay = (now: number) => DAY_MS - ((now + KST_OFFSET_MS) % DAY_MS) + MARGIN_MS;

export function subscribeKstDay(onChange: () => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const arm = () => { timer = setTimeout(() => { onChange(); arm(); }, msToNextKstDay(Date.now())); };
  arm();
  document.addEventListener('visibilitychange', onChange);
  window.addEventListener('focus', onChange);
  return () => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onChange);
    window.removeEventListener('focus', onChange);
  };
}

export function useKstToday(): string {
  return useSyncExternalStore(subscribeKstDay, kstToday, kstToday);
}
