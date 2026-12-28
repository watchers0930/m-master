// app/(dashboard)/seo-audit/hooks/use-run-section.ts
// '새 진단 실행' 접기 상태와 화면 안 이동. 직접 여닫은 선택이 자동 열림보다 우선하고, 도메인을 바꾸면 초기화한다.
'use client';

import { useCallback, useEffect, useState } from 'react';

export const SECTION_IDS = {
  technical: 'seo-technical',
  status: 'seo-status',
  reaudit: 'seo-reaudit',
} as const;

/** 스크롤과 초점을 함께 옮긴다. 대상은 tabIndex=-1 이어야 한다 */
export function focusSection(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ block: 'start' });
  el.focus({ preventScroll: true });
}

export function useRunSection(domainId: string | null) {
  const [choice, setChoice] = useState<boolean | null>(null);
  const [owner, setOwner] = useState(domainId);
  const [requests, setRequests] = useState(0);

  // 도메인이 바뀌면 선택을 버린다. 남겨 두면 되돌아왔을 때(A→B→A) 예전 선택이 자동 열림을 막는다
  if (owner !== domainId) {
    setOwner(domainId);
    setChoice(null);
  }

  // 접힌 채로는 초점을 받을 수 없으므로 열린 화면이 그려진 뒤에 옮긴다
  useEffect(() => {
    if (requests > 0) focusSection(SECTION_IDS.reaudit);
  }, [requests]);

  const setOpen = useCallback((open: boolean) => setChoice(open), []);
  const openSettings = useCallback(() => {
    setChoice(true);
    setRequests((n) => n + 1);
  }, []);

  return { choice: owner === domainId ? choice : null, setOpen, openSettings };
}
