'use client';

// 접히는 묶음(한 줄 막대 + 내용). 사이드바 '기타' 아코디언과 같은 표시(펼침 화살표·aria-expanded).
// - autoOpen: 사용자가 아직 열고 닫지 않았을 때의 기본값(예: 기록 0건·재개할 작업 있음 → 열림). 직접 누르면 그 선택을 따른다.
// - 닫혀도 내용은 빼지 않고 숨기기만 한다 — 진행 중인 실행 상태(멱등키·처리 중 표시)가 사라지지 않게.
// - open·onOpenChange를 주면 부모가 여닫는다(다른 곳의 링크로 열거나, 처음 열 때 조회할 때). 안 주면 스스로 관리한다.
// - 초기화가 필요하면(도메인 전환 등) 부모가 key를 바꾼다.
import { useState, type ReactNode } from 'react';

export function CollapsibleSection({ id, title, summary, autoOpen = false, open: controlled, onOpenChange, children }: {
  id: string; title: string; summary?: string; autoOpen?: boolean; children: ReactNode;
  open?: boolean; onOpenChange?: (open: boolean) => void;
}) {
  const [choice, setChoice] = useState<boolean | null>(null);
  const open = controlled ?? choice ?? autoOpen;
  const toggle = () => { setChoice(!open); onOpenChange?.(!open); };
  return (
    <section className="collapsible">
      <button type="button" className="card collapsible-toggle" aria-expanded={open} aria-controls={id} onClick={toggle}>
        <span className="card-title">{title}</span>
        {summary && <span className="collapsible-summary">{summary}</span>}
        <svg className="collapsible-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <polyline points="6,9 12,15 18,9" />
        </svg>
      </button>
      <div id={id} className="collapsible-body" hidden={!open}>{children}</div>
    </section>
  );
}
