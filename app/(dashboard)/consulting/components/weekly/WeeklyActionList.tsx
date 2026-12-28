// app/(dashboard)/consulting/components/weekly/WeeklyActionList.tsx
// 이번 주 할 일 3개. 문구와 순서는 서버가 정하고, 이동 경로는 고정 표(DESTINATION_LINKS)로만 만든다.
import Link from 'next/link';
import type { WeeklyAction, WeeklyEvidence } from '../../types';
import { DESTINATION_LINKS, evidenceValueText } from '../../weekly-text';

function ActionRow({ action, evidence }: { action: WeeklyAction; evidence: WeeklyEvidence[] }) {
  const link = action.destination ? DESTINATION_LINKS[action.destination] : null;
  const basis = evidence.filter((e) => action.evidenceIds.includes(e.id));
  return (
    <li className="print-keep" style={{ display: 'flex', gap: 12, padding: '12px 0', borderTop: '1px solid var(--n100)' }}>
      <span style={{ fontSize: 16, fontWeight: 700, color: 'var(--blue-400)', lineHeight: 1.3, minWidth: 14 }}>{action.priority}</span>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
        <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>{action.title}</p>
        <p style={{ fontSize: 12, color: 'var(--text)', lineHeight: 1.6 }}>{action.description}</p>
        <p style={{ fontSize: 12, color: 'var(--sub)' }}>다음 주에 볼 지표: {action.measure}</p>
        {basis.length > 0 && (
          <p style={{ fontSize: 12, color: 'var(--sub)' }}>
            근거: {basis.map((e) => `${e.label} ${evidenceValueText(e)}`).join(', ')}
          </p>
        )}
      </div>
      {link && (
        <Link href={link.href} className="btn btn-ghost" style={{ alignSelf: 'flex-start', flexShrink: 0 }}>{link.label}</Link>
      )}
    </li>
  );
}

export function WeeklyActionList({ actions, evidence }: { actions: readonly WeeklyAction[]; evidence: WeeklyEvidence[] }) {
  return (
    <div>
      <h3 style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 8 }}>이번 주 할 일</h3>
      <ol style={{ margin: 0, padding: 0, listStyle: 'none' }}>
        {actions.map((a) => <ActionRow key={a.id} action={a} evidence={evidence} />)}
      </ol>
    </div>
  );
}
