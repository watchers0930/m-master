// 브랜드 사실표 편집 (설계 content-fact-guard §3-2) — 할 수 있는 것·할 수 없는 것·금지 주장.
// 생성 프롬프트와 사실 검사기가 이 표를 읽는다. 저장은 설정 페이지의 '저장'(PUT /api/settings brand_guide)으로 함께 나간다.
'use client';

import {
  useBrandFactDraft, isValidFact, countInvalidFacts, FACT_MAX_ITEMS, FACT_TEXT_MAX, FACT_SOURCE_MAX,
  type BrandFact, type BrandFactKey, type BrandFacts,
} from '@/hooks/useBrandFacts';

const SECTIONS: { key: BrandFactKey; title: string; hint: string; placeholder: string; tone: { bg: string; border: string; color: string } }[] = [
  { key: 'capabilities', title: '할 수 있는 것', hint: '서비스가 실제로 제공하는 기능', placeholder: '예: 등기부 권리분석(압류·가압류·근저당)', tone: { bg: '#f0fdf4', border: '#bbf7d0', color: '#15803d' } },
  { key: 'not_supported', title: '할 수 없는 것', hint: '브랜드나 자사 서비스를 말하는 문단에 낱말이 모두 나오면 검토 대기(부정문도 포함)', placeholder: '예: 체납 조회', tone: { bg: '#fff7ed', border: '#fed7aa', color: '#c2410c' } },
  { key: 'forbidden_claims', title: '금지 주장', hint: '근거 없이 쓰면 안 되는 문구', placeholder: '예: 근거 없는 피해 통계', tone: { bg: '#fef2f2', border: '#fecaca', color: '#b91c1c' } },
];

const field: React.CSSProperties = {
  borderRadius: 7, border: '1px solid var(--border)', background: 'var(--surface)', padding: '7px 10px',
  fontSize: 12, color: 'var(--text)', fontFamily: 'inherit', minWidth: 0,
};

function FactList({ section, list, onChange }: { section: (typeof SECTIONS)[number]; list: BrandFact[]; onChange: (next: BrandFact[]) => void }) {
  const { draft, set, add, remove, error } = useBrandFactDraft(list, onChange);
  const onEnter = (e: React.KeyboardEvent) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); add(); } };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
        <span style={{ fontSize: 11.5, fontWeight: 700, color: section.tone.color }}>{section.title}</span>
        <span style={{ fontSize: 11, color: 'var(--sub)' }}>{section.hint}</span>
        <span style={{ fontSize: 11, color: 'var(--sub)', marginLeft: 'auto' }}>{list.length}/{FACT_MAX_ITEMS}</span>
      </div>
      {list.length > 0 && (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {list.map((f, i) => {
            const ok = isValidFact(f);
            return (
            <li key={`${f.text}-${i}`} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '6px 8px', borderRadius: 6, background: section.tone.bg, border: ok ? `1px solid ${section.tone.border}` : '1px dashed #dc2626' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12, color: 'var(--text)', wordBreak: 'break-word' }}>{f.text}</div>
                <div style={{ fontSize: 11, color: 'var(--sub)', wordBreak: 'break-word' }}>
                  근거: {f.source.trim() || <em style={{ color: '#b91c1c' }}>없음</em>} · 확인일: {f.verifiedAt || <em style={{ color: '#b91c1c' }}>없음</em>}
                </div>
                {!ok && <div style={{ fontSize: 11, color: '#b91c1c' }}>형식이 맞지 않아 저장되지 않습니다 — 삭제 후 근거·확인일과 함께 다시 추가하세요.</div>}
              </div>
              <button type="button" aria-label={`${f.text} 삭제`} onClick={() => remove(i)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: section.tone.color, fontSize: 15, lineHeight: 1, padding: 0 }}>×</button>
            </li>
            );
          })}
        </ul>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1.4fr 128px auto', gap: 6 }}>
        <input style={field} aria-label={`${section.title} 내용`} placeholder={section.placeholder} maxLength={FACT_TEXT_MAX}
          value={draft.text} onChange={(e) => set('text', e.target.value)} onKeyDown={onEnter} />
        <input style={field} aria-label={`${section.title} 근거`} placeholder="근거 (화면·문서·코드 위치)" maxLength={FACT_SOURCE_MAX}
          value={draft.source} onChange={(e) => set('source', e.target.value)} onKeyDown={onEnter} />
        <input style={field} type="date" required title="근거를 확인한 날짜(필수)" aria-label={`${section.title} 확인일(필수)`} value={draft.verifiedAt} onChange={(e) => set('verifiedAt', e.target.value)} />
        <button type="button" onClick={add} className="btn btn-ghost" style={{ fontSize: 11.5 }}>추가</button>
      </div>
      {error && <p role="alert" style={{ fontSize: 11, color: '#dc2626', margin: 0 }}>{error}</p>}
    </div>
  );
}

export default function BrandFactsEditor({ value, onChange }: { value: BrandFacts; onChange: (next: BrandFacts) => void }) {
  const invalid = countInvalidFacts(value);
  return (
    <div className="card">
      <div className="card-head">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--c400)" strokeWidth="1.8" strokeLinecap="round">
          <path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"/>
        </svg>
        <span className="card-title">브랜드 사실표</span>
        <span style={{ fontSize: 12, color: 'var(--sub)' }}>콘텐츠 생성과 사실 검사의 기준이 됩니다</span>
      </div>
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <p style={{ fontSize: 11.5, color: 'var(--sub)', margin: 0, lineHeight: 1.6 }}>
          확인한 사실만 근거와 함께 적으세요. 여기 없는 기능을 광고하거나 &lsquo;할 수 없는 것&rsquo;·&lsquo;금지 주장&rsquo;에 걸리는 글은 검토 대기로 저장됩니다.
          변경 내용은 상단 &lsquo;저장&rsquo;을 눌러야 반영됩니다.
        </p>
        {invalid > 0 && <p role="alert" style={{ fontSize: 11.5, color: '#dc2626', margin: 0 }}>형식이 맞지 않는 항목 {invalid}개 — 고치기 전에는 설정을 저장할 수 없습니다.</p>}
        {SECTIONS.map((s) => (
          <FactList key={s.key} section={s} list={value[s.key]} onChange={(next) => onChange({ ...value, [s.key]: next })} />
        ))}
      </div>
    </div>
  );
}
