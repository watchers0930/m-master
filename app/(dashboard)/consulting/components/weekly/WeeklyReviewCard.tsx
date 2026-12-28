// app/(dashboard)/consulting/components/weekly/WeeklyReviewCard.tsx
// 이번 주 판단 카드: 판단 문장 → 할 일 3개 → 근거 → 주의사항 → 신선도. 판단·계산은 서버(weekly-v1)가 하고 여기서는 표시만 한다.
'use client';

import type { ReactNode } from 'react';
import { signed, signedPercent } from '../../../analytics/components/performance-text';
import type { WeeklyReviewDTO } from '../../types';
import { formatKst } from '../../weekly-text';
import { FreshnessList } from './FreshnessList';
import { WeeklyActionList } from './WeeklyActionList';
import { WeeklyEvidenceList } from './WeeklyEvidenceList';

/** react-query 결과 중 카드에 필요한 부분만 */
export interface WeeklyQuery {
  data: WeeklyReviewDTO | undefined;
  error: Error | null;
  isFetching: boolean;
  refetch: () => unknown;
}

interface Props {
  query: WeeklyQuery;
  onPrint: () => void;
  printDisabled: boolean;
}

function Comparison({ value }: { value: NonNullable<WeeklyReviewDTO['comparison']> }) {
  const { current, previous, difference, changeRate } = value;
  return (
    <p style={{ fontSize: 12, color: 'var(--sub)' }}>
      가입 <strong style={{ color: 'var(--text)' }}>{current.toLocaleString('ko-KR')}건</strong>
      {' '}· 직전 30일 {previous.toLocaleString('ko-KR')}건 · 차이 {signed(difference)}건
      {changeRate !== null && ` (${signedPercent(changeRate)})`}
    </p>
  );
}

function ReviewBody({ review }: { review: WeeklyReviewDTO }) {
  const { verdict, period } = review;
  const held = verdict.state === 'held';
  return (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <p style={{ fontSize: 12, color: 'var(--sub)' }}>
          관측 기간 {period.current.from} ~ {period.current.to} (한국 시간, {period.days}일)
        </p>
        <h3 style={{ fontSize: 18, fontWeight: 700, lineHeight: 1.4, color: held ? 'var(--amber-700)' : 'var(--text)' }}>{verdict.title}</h3>
        <p style={{ fontSize: 13, color: 'var(--text)', lineHeight: 1.6 }}>{verdict.sentence}</p>
        {review.comparison && <Comparison value={review.comparison} />}
      </div>

      <WeeklyActionList actions={review.actions} evidence={review.evidence} />

      <div>
        <h3 style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 8 }}>근거 수치</h3>
        <WeeklyEvidenceList evidence={review.evidence} />
      </div>

      {review.cautions.length > 0 && (
        <div>
          <h3 style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 4 }}>읽을 때 주의할 점</h3>
          <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12, color: 'var(--sub)', lineHeight: 1.6 }}>
            {review.cautions.map((c) => <li key={c}>{c}</li>)}
          </ul>
        </div>
      )}

      <div>
        <FreshnessList items={review.freshness} loading={false} />
        <p style={{ fontSize: 12, color: 'var(--sub)', marginTop: 4 }}>확인 시각 {formatKst(review.checkedAt)}</p>
      </div>
    </>
  );
}

function CardState({ query }: { query: WeeklyQuery }): ReactNode {
  if (query.data) {
    return (
      <>
        {query.error && (
          <p role="alert" style={{ fontSize: 12, color: '#b91c1c' }}>
            새로 조회하지 못해 이전에 불러온 값을 보여줍니다. {query.error.message}
          </p>
        )}
        <ReviewBody review={query.data} />
      </>
    );
  }
  if (query.error) {
    return (
      <div role="alert" style={{ padding: '20px 0', textAlign: 'center', fontSize: 12 }}>
        <p style={{ fontWeight: 600, color: '#b91c1c' }}>이번 주 판단을 불러오지 못했습니다.</p>
        <p style={{ color: 'var(--sub)', marginTop: 4 }}>{query.error.message}</p>
        <p style={{ color: 'var(--sub)', marginTop: 4 }}>아래 AI 전략 제안은 계속 사용할 수 있습니다.</p>
      </div>
    );
  }
  return (
    <div role="status" style={{ minHeight: 220, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, color: 'var(--sub)' }}>
      이번 주 판단을 불러오는 중…
    </div>
  );
}

export function WeeklyReviewCard({ query, onPrint, printDisabled }: Props) {
  return (
    <section className="card" aria-labelledby="weekly-review-title">
      <div className="card-head" style={{ flexWrap: 'wrap' }}>
        <h2 id="weekly-review-title" className="card-title">이번 주 판단</h2>
        <button type="button" className="btn btn-ghost" disabled={query.isFetching} onClick={() => { void query.refetch(); }}>
          {query.isFetching ? '조회 중…' : '다시 조회'}
        </button>
        <button
          type="button" className="btn btn-ghost" disabled={printDisabled} onClick={onPrint}
          title={printDisabled ? '화면을 다 불러온 뒤 인쇄할 수 있습니다' : '인쇄 창에서 PDF로 저장할 수 있습니다'}
        >
          인쇄 · PDF 저장
        </button>
      </div>
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 18 }}>
        <CardState query={query} />
      </div>
    </section>
  );
}
