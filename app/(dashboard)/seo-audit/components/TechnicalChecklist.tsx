// app/(dashboard)/seo-audit/components/TechnicalChecklist.tsx
// 기술 체크 — 실패 → 주의 → 미확인은 펼치고, 통과·해당 없음은 개수로 접는다.
// 미확인은 위반이 아니다. 문제가 없을 때도 점검 범위와 미확인 수를 함께 보인다.
'use client';

import type { CheckStatus, SeoCheckResult } from '@/types/seo';
import { CHECK_STATUS_META } from '../constants';
import { crawlScopeText } from '../seo-text';
import { CheckRow } from './CheckRow';
import { Fold } from './Fold';

const OPEN: CheckStatus[] = ['fail', 'warning', 'unknown'];
const FOLDED: CheckStatus[] = ['pass', 'not_applicable'];

function Rows({ checks }: { checks: SeoCheckResult[] }) {
  return <ul style={{ margin: 0, padding: 0 }}>{checks.map((c) => <CheckRow key={c.key} c={c} />)}</ul>;
}

export function TechnicalChecklist({ checks, crawledPages }: { checks: SeoCheckResult[]; crawledPages: number | null }) {
  const of = (status: CheckStatus) => checks.filter((c) => c.status === status).sort((a, b) => b.weight - a.weight);
  const open = OPEN.flatMap(of);
  const unknown = of('unknown').length;
  const problems = open.length - unknown;

  return (
    <div className="card">
      <div className="card-head">
        <h3 className="card-title">{problems > 0 ? `확인할 문제 ${problems}개` : '확인한 범위에서 문제 없음'}</h3>
        <span style={{ fontSize: 12, color: 'var(--sub)' }}>{crawlScopeText(crawledPages)} · 미확인 {unknown}개</span>
      </div>
      {open.length > 0 && <Rows checks={open} />}
      {FOLDED.map((status) => {
        const rows = of(status);
        return rows.length > 0 && (
          <Fold key={status} label={`${CHECK_STATUS_META[status].label} ${rows.length}개`} padded><Rows checks={rows} /></Fold>
        );
      })}
    </div>
  );
}
