// app/(dashboard)/seo-audit/components/keywords/KeywordActions.tsx
// 키워드 리서치·선택 순위 갱신의 입력과 비용 안내(표시만). 실행·멱등키는 use-keyword-actions 가 소유한다.
'use client';

import { SEED_LIMIT } from '@/lib/seo/seed-keywords';
import { ENGINE_LABELS } from '../../constants';
import { MAX_COMBO, type KeywordActionsState } from '../../hooks/use-keyword-actions';

const PLAN_REQUIRED = 'Starter 플랜부터 사용할 수 있습니다';
const COST_NOTE = '외부 수집 비용이 발생하며 월 한도에서 차감됩니다.';

const block = { padding: '10px 16px', borderBottom: '1px solid var(--border2)', display: 'flex', flexDirection: 'column', gap: 6 } as const;
const cost = { fontSize: 12, color: 'var(--amber-700)' } as const;

function RefreshHint({ a }: { a: KeywordActionsState }) {
  if (a.overLimit) {
    return (
      <span role="status" style={{ fontSize: 12, color: '#dc2626' }}>
        조합이 {MAX_COMBO}개를 넘습니다(키워드 {a.selectedCount} × 엔진 {a.engines.length} = {a.comboCount}). 선택을 줄여 주세요.
      </span>
    );
  }
  if (a.engines.length < 2) return null;
  return (
    <span role="status" style={cost}>
      서로 다른 엔진의 키워드를 함께 선택하면 각 키워드가 선택된 모든 엔진({a.engines.map((e) => ENGINE_LABELS[e]).join('·')})으로 조회되어 조합이 늘어납니다.
    </span>
  );
}

export function KeywordActions({ actions: a, canWrite, hasRows }: { actions: KeywordActionsState; canWrite: boolean; hasRows: boolean }) {
  const canRefresh = canWrite && !a.busy && a.selectedCount > 0 && !a.overLimit;
  return (
    <>
      <div style={block}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            type="text" value={a.researchText} onChange={(e) => a.setResearchText(e.target.value)} disabled={a.busy}
            aria-label={`주제 키워드 (쉼표 구분, 최대 ${SEED_LIMIT}개 — 넣으면 관련 검색어를, 비우면 사이트 첫 화면 기준으로 찾습니다)`}
            placeholder={`주제 키워드 (예: 전세사기, 근저당확인 · 최대 ${SEED_LIMIT}개 · 비우면 사이트 기준)`}
            style={{ flex: 1, minWidth: 200, height: 32, borderRadius: 7, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', fontSize: 12, padding: '0 10px', fontFamily: 'inherit' }}
          />
          <button
            type="button" className="btn btn-primary" style={{ opacity: canWrite ? 1 : 0.5 }}
            disabled={!canWrite || a.busy} title={canWrite ? undefined : PLAN_REQUIRED} onClick={() => { void a.research(); }}
          >
            {a.researching ? '요청 중…' : '키워드 리서치'}
          </button>
        </div>
        <p style={cost}>키워드 리서치: {COST_NOTE}</p>
      </div>

      {hasRows && (
        <div style={block}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: 'var(--sub)' }}>
              선택 {a.selectedCount}{a.engines.length > 0 && ` · 엔진 ${a.engines.length}`} · 조합{' '}
              <strong style={{ color: a.overLimit ? '#dc2626' : 'var(--text)' }}>{a.comboCount}</strong>/{MAX_COMBO}
            </span>
            <button
              type="button" className="btn btn-teal" style={{ opacity: canRefresh ? 1 : 0.5 }}
              disabled={!canRefresh} title={canWrite ? '선택한 키워드의 지금 검색 결과 순위를 확인합니다' : PLAN_REQUIRED} onClick={() => { void a.refresh(); }}
            >
              {a.refreshing ? '갱신 중…' : '선택 순위 갱신'}
            </button>
          </div>
          <p style={cost}>선택 순위 갱신: {COST_NOTE}</p>
          <RefreshHint a={a} />
        </div>
      )}

      {a.message && (
        <p role={a.message.ok ? 'status' : 'alert'} style={{ fontSize: 12, color: a.message.ok ? 'var(--green-700)' : '#dc2626', padding: '8px 16px' }}>{a.message.text}</p>
      )}
    </>
  );
}
