'use client';

import type { VisitorPeriod } from '@/types/visitors';

const OPTIONS: { value: VisitorPeriod; label: string }[] = [
  { value: 'today', label: '오늘' },
  { value: 'this_week', label: '이번 주' },
  { value: 'this_month', label: '이번 달' },
  { value: '7d', label: '최근 7일' },
  { value: '30d', label: '최근 30일' },
  { value: '90d', label: '최근 90일' },
  { value: '365d', label: '최근 1년' },
];

export function PeriodPicker({ value, onChange }: { value: VisitorPeriod; onChange: (v: VisitorPeriod) => void }) {
  return (
    <div role="group" aria-label="기간" style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
      {OPTIONS.map(opt => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            style={{
              padding: '5px 10px',
              fontSize: 11,
              borderRadius: 6,
              border: `1px solid ${active ? 'var(--blue-400)' : 'var(--border)'}`,
              background: active ? 'var(--blue-400)' : 'var(--surface)',
              color: active ? '#fff' : 'var(--text)',
              fontWeight: active ? 600 : 500,
              cursor: 'pointer',
              fontFamily: 'inherit',
              transition: 'all 0.15s',
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
