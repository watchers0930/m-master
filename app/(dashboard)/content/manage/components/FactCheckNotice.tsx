// 사실 관문 경고 — "근거 확인 필요 N건" + 해당 문장 (설계 content-fact-guard §3-3).
// 표시 전용. 검토 대기 전환·승인 가능 여부는 서버가 판정한다.
'use client';

import { useState } from 'react';
import { useFactCheckView, type FactCheckIssueKind } from '@/hooks/useFactCheckView';
import type { FactCheckResult } from '@/types/content-fact-check';

const PREVIEW = 3;

const KIND_LABEL: Record<FactCheckIssueKind, string> = {
  number: '근거 없는 수치', not_supported: '미지원 기능', forbidden_claims: '금지 주장', legal: '법률 확인',
};

const WARNING_TEXT: Record<FactCheckResult['warnings'][number], string> = {
  brand_facts_missing: '브랜드 사실표가 비어 있어 기능·금지 주장 검사는 하지 않았습니다. 설정에서 사실표를 채워 주세요.',
  brand_facts_invalid: '브랜드 사실표 형식에 문제가 있어 기능·금지 주장 검사를 하지 못했습니다. 설정에서 사실표를 확인해 주세요.',
};

const warnStyle: React.CSSProperties = { fontSize: 11, color: 'var(--amber-700)', margin: 0 };

export default function FactCheckNotice({ factCheck }: { factCheck: FactCheckResult | null | undefined }) {
  const view = useFactCheckView(factCheck);
  const [open, setOpen] = useState(false);

  if (view.state === 'none') return null;
  if (view.state === 'failed') {
    return <p role="alert" style={warnStyle}>자동 사실 검사를 하지 못했습니다. 본문의 수치·기능 설명을 직접 확인한 뒤 승인하세요.</p>;
  }

  const warnings = view.warnings.map((w) => <p key={w} style={warnStyle}>{WARNING_TEXT[w] ?? w}</p>);

  if (view.total === 0) {
    return (
      <>
        <p style={{ fontSize: 11, color: 'var(--green-700)', margin: 0 }}>사실 검사: 근거 없는 수치·금지 주장·법률 설명 없음</p>
        {warnings}
      </>
    );
  }

  const shown = open ? view.issues : view.issues.slice(0, PREVIEW);
  const omitted = view.total - view.issues.length;

  return (
    <div role="alert" style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '8px 10px', borderRadius: 6, border: '1px solid #fde68a', background: '#fffbeb' }}>
      <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--amber-700)' }}>
        근거 확인 필요 {view.total}건
        <span style={{ fontWeight: 400, marginLeft: 6 }}>— 제공 자료·브랜드 사실표에 없는 내용이거나 법률 설명입니다. 출처(법률은 국가법령정보센터 원문)를 확인한 뒤 승인하세요.</span>
      </span>
      <ul id="fact-check-issues" style={{ margin: 0, paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 4 }}>
        {shown.map((it, i) => (
          <li key={`${it.kind}-${i}`} style={{ fontSize: 11.5, color: 'var(--text)', lineHeight: 1.5 }}>
            <span style={{ fontSize: 11, color: 'var(--sub)', marginRight: 6 }}>{KIND_LABEL[it.kind] ?? it.kind}</span>
            <mark style={{ background: '#fde68a', color: 'inherit', padding: '0 2px', borderRadius: 2 }}>{it.text}</mark>
            {it.sentence && it.sentence !== it.text && <span style={{ display: 'block', color: 'var(--sub)' }}>{it.sentence}</span>}
          </li>
        ))}
      </ul>
      {view.issues.length > PREVIEW && (
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls="fact-check-issues"
          style={{ alignSelf: 'flex-start', background: 'none', border: 'none', padding: 0, fontSize: 11, color: 'var(--blue-500)', cursor: 'pointer', fontFamily: 'inherit' }}>
          {open ? '접기' : `${view.issues.length - PREVIEW}건 더 보기`}
        </button>
      )}
      {omitted > 0 && <span style={{ fontSize: 11, color: 'var(--sub)' }}>표시 상한으로 {omitted}건은 생략했습니다.</span>}
      {warnings}
    </div>
  );
}
