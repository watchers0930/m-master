// app/(dashboard)/consulting/board/components/BoardSectionTabs.tsx
// 보드 섹션 탭(WAI-ARIA 탭 패턴): 선택 탭만 Tab 정지점(roving tabindex), ←/→·Home/End 로 이동과 동시에 선택(자동 활성화),
// 각 탭은 aria-controls 로 패널(BOARD_PANEL_ID)과 연결된다. 패널은 page 가 id·aria-labelledby 로 붙인다.
'use client';

import { useRef, type KeyboardEvent } from 'react';
import { BOARD_SECTIONS, type BoardSection } from '../constants';

export const BOARD_PANEL_ID = 'board-section-panel';
export const boardTabId = (s: BoardSection) => `board-section-tab-${s}`;

interface Props {
  value: BoardSection;
  onChange: (s: BoardSection) => void;
}

export function BoardSectionTabs({ value, onChange }: Props) {
  const refs = useRef(new Map<BoardSection, HTMLButtonElement>());

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const i = BOARD_SECTIONS.findIndex((s) => s.key === value);
    const last = BOARD_SECTIONS.length - 1;
    const next =
      e.key === 'ArrowRight' ? (i + 1) % BOARD_SECTIONS.length
      : e.key === 'ArrowLeft' ? (i - 1 + BOARD_SECTIONS.length) % BOARD_SECTIONS.length
      : e.key === 'Home' ? 0
      : e.key === 'End' ? last
      : null;
    if (next === null) return;
    e.preventDefault();
    const key = BOARD_SECTIONS[next].key;
    refs.current.get(key)?.focus();
    if (key !== value) onChange(key);
  };

  return (
    <div role="tablist" aria-label="보드 섹션" style={{ display: 'flex', gap: 8 }}>
      {BOARD_SECTIONS.map((s) => {
        const selected = value === s.key;
        return (
          <button
            key={s.key}
            ref={(el) => { if (el) refs.current.set(s.key, el); else refs.current.delete(s.key); }}
            type="button"
            role="tab"
            id={boardTabId(s.key)}
            aria-selected={selected}
            aria-controls={BOARD_PANEL_ID}
            tabIndex={selected ? 0 : -1}
            className={selected ? 'btn btn-teal' : 'btn btn-ghost'}
            onKeyDown={onKeyDown}
            onClick={() => { if (!selected) onChange(s.key); }}
          >
            {s.label}
          </button>
        );
      })}
    </div>
  );
}
