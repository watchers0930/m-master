// app/(dashboard)/visibility/components/VisibilityFilters.tsx
// 조회 필터 UI (시장·질문·엔진·기간). 상태는 use-visibility-scope 가 소유한다.
'use client';

import type { ReactNode } from 'react';
import { MARKETS, type EngineId, type Market, type VisibilityQueryDTO } from '@/types/visibility';
import { MARKET_ENGINES } from '@/lib/market/constants';
import type { ScopeFilters } from '../api';
import { ALL_ENGINES, ENGINE_LABELS, MARKET_LABELS } from '../constants';
import type { DateRange, FilterPatch } from '../hooks/use-visibility-scope';
import { DateRangeFields } from './DateRangeFields';

interface Props {
  value: ScopeFilters;
  range: DateRange | null;
  customRange: boolean;
  queries: VisibilityQueryDTO[];
  /** 아직 불러오지 않은 질문이 더 있는지 */
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  /** 질문 목록을 못 불러왔을 때의 안내 */
  notice: ReactNode;
  onChange: (patch: FilterPatch) => void;
  onRangeChange: (range: DateRange | null) => void;
}

const selectStyle: React.CSSProperties = {
  height: 32,
  borderRadius: 7,
  border: '1px solid var(--border)',
  background: 'var(--surface)',
  color: 'var(--text)',
  fontSize: 12,
  padding: '0 8px',
  fontFamily: 'inherit',
};

const labelStyle: React.CSSProperties = { fontSize: 12, color: 'var(--sub)', fontWeight: 600 };

export function VisibilityFilters({ value, range, customRange, queries, hasMore, loadingMore, onLoadMore, notice, onChange, onRangeChange }: Props) {
  return (
    <div className="card" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: 12, padding: '12px 16px' }}>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={labelStyle}>시장</span>
        <select style={selectStyle} value={value.market} onChange={(e) => onChange({ market: e.target.value as Market })}>
          {MARKETS.map((m) => (
            <option key={m} value={m}>{MARKET_LABELS[m]}</option>
          ))}
        </select>
      </label>

      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={labelStyle}>질문</span>
        <select
          style={{ ...selectStyle, maxWidth: 220 }}
          value={value.queryId ?? ''}
          onChange={(e) => onChange({ queryId: e.target.value || null })}
        >
          <option value="">전체 질문</option>
          {queries.map((q) => (
            <option key={q.id} value={q.id}>{q.query.length > 32 ? `${q.query.slice(0, 32)}…` : q.query}</option>
          ))}
        </select>
      </label>
      {hasMore && (
        <button type="button" className="btn btn-ghost" style={{ height: 32 }} disabled={loadingMore} title="최근에 추가한 질문부터 불러옵니다" onClick={onLoadMore}>
          {loadingMore ? '불러오는 중…' : '질문 목록 더 불러오기'}
        </button>
      )}

      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={labelStyle}>엔진</span>
        <select
          style={selectStyle}
          value={value.engine ?? ''}
          onChange={(e) => onChange({ engine: (e.target.value || null) as EngineId | null })}
        >
          <option value="">전체 엔진</option>
          {ALL_ENGINES.filter((en) => MARKET_ENGINES[value.market].includes(en)).map((en) => (
            <option key={en} value={en}>{ENGINE_LABELS[en]}</option>
          ))}
        </select>
      </label>

      <DateRangeFields value={range} custom={customRange} inputStyle={selectStyle} labelStyle={labelStyle} onChange={onRangeChange} />
      {notice && <div style={{ flexBasis: '100%' }}>{notice}</div>}
    </div>
  );
}
