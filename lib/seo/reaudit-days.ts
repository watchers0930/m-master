// lib/seo/reaudit-days.ts — 6-5 정기 재진단 주기 값(의존성 없음). reaudit.ts(크론·설정)와 tasks.ts(유료 제출 관문)가 같이 쓴다.
export const REAUDIT_DAYS = [7, 14, 30] as const;
export type ReauditDays = (typeof REAUDIT_DAYS)[number];
export const isReauditOn = (days: number | null | undefined) => (REAUDIT_DAYS as readonly number[]).includes(days ?? -1);
