// app/(dashboard)/consulting/components/weekly/FreshnessList.tsx
// 근거 신선도(SEO·GEO·GA4). 주간 카드와 생성 패널이 같은 조회 결과를 이 컴포넌트로 표시한다. 판정은 서버 값 그대로다.
import type { SourceFreshness } from '../../types';
import { FRESHNESS_META, FRESHNESS_SOURCES, freshnessDetail, newerAttemptText } from '../../weekly-text';

interface Props {
  /** null = 조회 중이거나 실패. 신선하다고 추정하지 않는다 */
  items: readonly SourceFreshness[] | null;
  loading: boolean;
  /** 재조회에 실패해 이전 값을 보여주는 중 */
  outdated?: boolean;
}

function Row({ item }: { item: SourceFreshness }) {
  const meta = FRESHNESS_META[item.state];
  const detail = freshnessDetail(item);
  const newer = newerAttemptText(item);
  return (
    <li className="print-keep" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8, rowGap: 2, fontSize: 12, lineHeight: 1.6 }}>
      <span style={{ fontWeight: 700, color: 'var(--text)', minWidth: 34 }}>{FRESHNESS_SOURCES[item.source].label}</span>
      <span style={{ fontWeight: 700, color: meta.color }}>{meta.label}</span>
      {detail && <span style={{ color: 'var(--sub)' }}>{detail}</span>}
      {newer && <span style={{ color: 'var(--amber-700)' }}>{newer}</span>}
    </li>
  );
}

export function FreshnessList({ items, loading, outdated = false }: Props) {
  return (
    <div>
      <p style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)', marginBottom: 4 }}>
        근거 신선도 <span style={{ fontWeight: 400, color: 'var(--sub)' }}>한국 시간 · 14일을 넘기면 ‘오래됨’</span>
      </p>
      {items && outdated && (
        <p role="alert" style={{ fontSize: 12, color: '#b91c1c', marginBottom: 4 }}>
          새로 조회하지 못해 이전 조회 결과를 보여줍니다. ‘이번 주 판단’에서 다시 조회하세요.
        </p>
      )}
      {items ? (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
          {items.map((item) => <Row key={item.source} item={item} />)}
        </ul>
      ) : (
        <p style={{ fontSize: 12, color: loading ? 'var(--sub)' : '#b91c1c' }}>
          {loading ? '확인하는 중…' : '신선도를 확인하지 못했습니다. ‘이번 주 판단’에서 다시 조회하세요.'}
        </p>
      )}
    </div>
  );
}
