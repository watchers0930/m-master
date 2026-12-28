// app/(dashboard)/visibility/components/DateRangeFields.tsx
// 시작일·종료일 입력. 보낼 수 있는 기간이 될 때만 부모에 알린다 —
// 연도를 치는 중간값('0002-…')이나 빈 날짜, 거꾸로 된 기간은 화면에만 두고 이유를 보여준다.
'use client';

import { useState } from 'react';
import { kstToday } from '../../analytics/components/performance-text';
import type { DateRange } from '../hooks/use-visibility-scope';
import { rangeProblem } from '../visibility-text';

interface Props {
  /** 지금 조회 중인 기간. 서버 기본 기간을 아직 모르면 null */
  value: DateRange | null;
  /** 직접 고른 기간인지(기본 기간이면 false) */
  custom: boolean;
  inputStyle: React.CSSProperties;
  labelStyle: React.CSSProperties;
  onChange: (range: DateRange | null) => void;
}

export function DateRangeFields({ value, custom, inputStyle, labelStyle, onChange }: Props) {
  const [draft, setDraft] = useState<{ base: DateRange; next: DateRange } | null>(null);
  // 조회 기간이 다른 경로로 바뀌면(오늘까지 늘리기 등) 입력하던 값은 버린다
  const live = draft && value && draft.base.from === value.from && draft.base.to === value.to ? draft.next : null;
  const shown = live ?? value;
  const today = kstToday();
  const problem = live && rangeProblem(live.from, live.to, today);

  const edit = (patch: Partial<DateRange>) => {
    if (!value || !shown) return;
    const next = { from: shown.from, to: shown.to, ...patch };
    if (rangeProblem(next.from, next.to, today)) { setDraft({ base: value, next }); return; }
    setDraft(null);
    onChange(next);
  };

  return (
    <>
      {([['from', '시작일'], ['to', '종료일']] as const).map(([key, label]) => (
        <label key={key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={labelStyle}>{label}</span>
          <input
            type="date" style={inputStyle} max={today} disabled={!value}
            value={shown?.[key] ?? ''} aria-invalid={!!problem} aria-describedby={problem ? 'vis-range-problem' : undefined}
            onChange={(e) => edit({ [key]: e.target.value })}
          />
        </label>
      ))}
      {custom && (
        <button type="button" className="btn btn-ghost" style={{ height: 32 }} onClick={() => { setDraft(null); onChange(null); }}>
          기본 기간으로
        </button>
      )}
      {problem && <p id="vis-range-problem" role="alert" style={{ flexBasis: '100%', fontSize: 12, color: '#dc2626' }}>{problem}. 고치기 전까지 이전 기간을 보여줍니다.</p>}
    </>
  );
}
