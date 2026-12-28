// app/(dashboard)/visibility/components/VerdictSection.tsx
// 서버 판정 문장과 근거가 되는 질문 묶음 세 개. 언급과 인용은 분모가 달라 따로 적는다.
'use client';

import type { GroupSummary, VisibilityOverview } from '@/types/visibility-overview';
import { formatRate } from '../constants';
import { GROUP_LABELS, count, sampleText } from '../visibility-text';

function Figure({ label, text, rate, measured }: { label: string; text: string; rate: number | null; measured: number }) {
  return (
    <div style={{ flex: 1, minWidth: 90 }}>
      <dt style={{ fontSize: 12, color: 'var(--sub)' }}>{label}</dt>
      <dd style={{ margin: 0 }}>
        <span style={{ display: 'block', fontSize: 18, fontWeight: 700, color: rate === null ? 'var(--sub)' : 'var(--text)', lineHeight: 1.4 }}>{text}</span>
        <span style={{ fontSize: 12, color: 'var(--sub)' }}>{rate !== null && `${formatRate(rate)} · `}측정된 질문 {count(measured)}개</span>
      </dd>
    </div>
  );
}

function Group({ g }: { g: GroupSummary }) {
  const text = sampleText(g);
  return (
    <section className="vis-group" aria-label={`${GROUP_LABELS[g.group]} 질문`}>
      <h3 style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: 'var(--text)', marginBottom: 6 }}>
        {GROUP_LABELS[g.group]} 질문 {count(g.questionCount)}개
        {g.mentionState === 'zero' && <span className="vis-tag vis-tag-zero">언급 0</span>}
      </h3>
      {g.questionCount === 0 ? <p style={{ fontSize: 12, color: 'var(--sub)' }}>이 범위에 해당하는 질문이 없습니다</p> : (
        <>
          <dl style={{ display: 'flex', flexWrap: 'wrap', gap: 12, margin: 0 }}>
            <Figure label="언급" text={text.mention} rate={g.mentionRate} measured={g.mentionMeasuredQuestions} />
            <Figure label="자사 인용" text={text.citation} rate={g.citationRate} measured={g.citationMeasuredQuestions} />
          </dl>
          {text.rest.length > 0 && <p style={{ fontSize: 11, color: 'var(--sub)', marginTop: 6 }}>{text.rest.join(' · ')}</p>}
        </>
      )}
    </section>
  );
}

export function VerdictSection({ verdict, groups }: Pick<VisibilityOverview, 'verdict' | 'groups'>) {
  return (
    <section className="card" aria-labelledby="vis-verdict" style={{ padding: 16, gap: 12 }}>
      <div>
        <h2 id="vis-verdict" style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)', lineHeight: 1.5 }}>{verdict.sentence}</h2>
        {verdict.notes.map((n) => <p key={n.code} style={{ fontSize: 12, color: 'var(--sub)', marginTop: 2 }}>{n.text}</p>)}
      </div>
      <div className="vis-groups">{groups.map((g) => <Group key={g.group} g={g} />)}</div>
      <p style={{ fontSize: 12, color: 'var(--sub)' }}>숫자는 건수/유효 표본입니다. 언급은 추천과 다릅니다.</p>
    </section>
  );
}
