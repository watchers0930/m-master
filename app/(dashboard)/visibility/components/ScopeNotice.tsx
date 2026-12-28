// app/(dashboard)/visibility/components/ScopeNotice.tsx
// 지금 보는 수치의 범위(시장·도메인·질문·엔진·날짜)와 최근 수집 상태. 기간 뒤에 수집한 기록이 있으면 따로 알린다.
'use client';

import Link from 'next/link';
import type { VisibilityOverview } from '@/types/visibility-overview';
import { formatKst, formatKstDate } from '@/lib/utils/kst';
import { ENGINE_LABELS, MARKET_LABELS, STATUS_META } from '../constants';
import { count } from '../visibility-text';

interface Props {
  overview: VisibilityOverview | undefined;
  domainUrl: string | null;
  domainMissing: boolean;
  queryText: string | null;
  onExtendToToday: (from: string) => void;
}

const line = { fontSize: 12, color: 'var(--sub)', lineHeight: 1.6 } as const;

function CaptureStatus({ overview }: { overview: VisibilityOverview }) {
  const { lastAttempt, lastSuccessAt } = overview;
  if (!lastAttempt) return <p style={line}>이 기간에 수집한 기록이 없습니다</p>;
  return (
    <p style={line}>
      최근 수집 시도 {formatKst(lastAttempt.at)} · {STATUS_META[lastAttempt.status].label}
      {lastAttempt.status !== 'ok' && ` · 최근 성공 ${lastSuccessAt ? formatKst(lastSuccessAt) : '없음'}`}
    </p>
  );
}

export function ScopeNotice({ overview, domainUrl, domainMissing, queryText, onExtendToToday }: Props) {
  if (!overview && !domainUrl && !domainMissing) return null;
  const f = overview?.filters;
  const after = overview?.afterRange;
  return (
    <section className="card" aria-label="조회 범위" style={{ padding: '10px 16px', gap: 4 }}>
      {domainMissing && <p role="status" style={line}>요청한 도메인을 찾을 수 없어 전체 기준으로 표시합니다.</p>}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
        <p style={{ ...line, color: 'var(--text)', flex: 1, minWidth: 220 }}>
          {f ? [
            MARKET_LABELS[f.market],
            domainUrl ? `도메인 ${domainUrl}` : '전체 도메인',
            queryText ? `질문 '${queryText}'` : '전체 질문',
            f.engine ? ENGINE_LABELS[f.engine] : '전체 엔진',
            `${f.from} ~ ${f.to}`,
          ].join(' · ') : domainUrl && `도메인 ${domainUrl}`}
        </p>
        {domainUrl && <Link href="/visibility" className="btn btn-ghost" style={{ padding: '4px 10px' }}>전체 보기</Link>}
      </div>
      {overview && <CaptureStatus overview={overview} />}
      {f && after && (
        <div role="status" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
          <p style={{ ...line, color: 'var(--amber-700)' }}>
            이 기간 이후 {count(after.attempts)}건 수집(최근 {formatKstDate(after.lastAt).slice(5)}). 종료일을 오늘로 바꾸면 포함됩니다
          </p>
          <button type="button" className="btn btn-ghost" style={{ padding: '4px 10px' }} onClick={() => onExtendToToday(f.from)}>종료일을 오늘로</button>
        </div>
      )}
    </section>
  );
}
