// app/(dashboard)/seo-audit/components/ReauditQuoteTable.tsx
// 정기 재진단 도메인별 1회 예상 비용 표(minteq 설계 §3.5). 금액·합계·완전성은 서버 값만 보여 준다(재계산 없음).
// 비용 미확인·기준 진단 없음은 0원으로 보이지 않고 사유를 그대로 보인다.
// 합계가 불완전하면 '확인된 금액만 더한 부분 합계'로 밝히고, 실제 비용은 그보다 클 수 있다고 적는다(방향 오해 방지).
'use client';

import type { ReauditQuote, ReauditQuoteDomain } from '../api';
import { OPERATION_LABELS, formatDateTime } from '../constants';

const krw = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const th = { padding: '6px 8px', textAlign: 'left', fontSize: 12, color: 'var(--sub)', fontWeight: 600 } as const;
const td = { padding: '6px 8px', borderTop: '1px solid var(--border2)', fontSize: 12, color: 'var(--text)', verticalAlign: 'top' } as const;

function costCell(d: ReauditQuoteDomain): string {
  if (d.status === 'no_base_audit') return '기준 진단 없음(재진단 대상 아님)';
  if (d.status === 'cost_unknown' || d.estimateKrw === null) return `비용 미확인${d.unknownReason ? ` — ${d.unknownReason}` : ''}`;
  return `약 ${krw(d.estimateKrw)}`;
}

const isUnknownCost = (d: ReauditQuoteDomain) => d.status === 'cost_unknown' || (d.status === 'ok' && d.estimateKrw === null);

/** 재진단될 비용 중 확인되지 않은 부분이 있는가(비용 미확인 도메인·50개 초과·합계 산정 불가). 켜기 전 별도 확인에 쓴다. */
export function quoteHasUnknownCost(quote: ReauditQuote): boolean {
  if (quote.truncated || quote.domains.some(isUnknownCost)) return true;
  return quote.total.estimateKrw === null && quote.domains.some((d) => d.status !== 'no_base_audit');
}

/** 합계 줄 문구 — 금액은 서버 total 그대로, 불완전 사유만 도메인 상태로 고른다. */
function totalText(quote: ReauditQuote): { amount: string; note: string | null } {
  const { total, domains, truncated } = quote;
  const unknown = domains.filter(isUnknownCost).length;
  if (total.estimateKrw === null) {
    return {
      amount: '산정 불가',
      note: domains.every((d) => d.status === 'no_base_audit')
        ? '기준 진단이 있는 도메인이 없어 재진단 대상이 없습니다'
        : '합계를 산정하지 못했습니다 — 도메인별 금액과 사유를 확인하세요',
    };
  }
  if (total.complete && !truncated) return { amount: `약 ${krw(total.estimateKrw)}`, note: null };
  const reasons = [
    unknown > 0 ? `비용을 확인하지 못한 도메인 ${unknown}개` : null,
    truncated ? '50개를 넘어 산정하지 않은 도메인' : null,
  ].filter(Boolean);
  if (reasons.length === 0) {
    // 기준 진단 없음만 남은 경우 — 그 도메인은 재진단하지 않으므로 합계에 더할 비용이 없다.
    return { amount: `약 ${krw(total.estimateKrw)}`, note: '기준 진단이 없는 도메인은 재진단하지 않아 합계에 포함하지 않았습니다' };
  }
  return {
    amount: `확인된 금액만 더한 부분 합계 약 ${krw(total.estimateKrw)}`,
    note: `${reasons.join('·')}의 비용이 빠져 있어 실제 비용은 이보다 클 수 있습니다`,
  };
}

function basisText(d: ReauditQuoteDomain): string {
  if (d.basis.length === 0) return '—';
  return d.basis.map((b) => `${OPERATION_LABELS[b.operation] ?? b.operation} ${b.units}회 ${krw(b.krw)}`).join(' · ');
}

export function ReauditQuoteTable({ quote }: { quote: ReauditQuote }) {
  const excluded = [...new Set(quote.domains.flatMap((d) => d.excluded))];
  const { planLimits } = quote;
  const sum = totalText(quote);
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr><th style={th}>도메인</th><th style={th}>1회 예상 비용</th><th style={th}>산정 기준</th></tr>
          </thead>
          <tbody>
            {quote.domains.map((d) => (
              <tr key={d.domainId}>
                <td style={td}>{d.host}</td>
                <td style={{ ...td, color: d.status === 'ok' ? 'var(--text)' : 'var(--amber-700)', whiteSpace: 'nowrap' }}>{costCell(d)}</td>
                <td style={{ ...td, color: 'var(--sub)' }}>{basisText(d)}</td>
              </tr>
            ))}
            <tr>
              <td style={{ ...td, fontWeight: 700 }}>합계(1회)</td>
              <td style={{ ...td, fontWeight: 700, whiteSpace: 'nowrap' }} colSpan={2}>
                {sum.amount}
                {sum.note && <span style={{ fontWeight: 400, color: 'var(--amber-700)', whiteSpace: 'normal' }}> · {sum.note}</span>}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      {quote.truncated && <p style={{ fontSize: 12, color: 'var(--amber-700)', margin: 0 }}>도메인이 많아 처음 50개만 산정했습니다.</p>}
      {quote.total.note && <p style={{ fontSize: 12, color: 'var(--sub)', margin: 0 }}>{quote.total.note}</p>}
      {excluded.map((e) => <p key={e} style={{ fontSize: 12, color: 'var(--sub)', margin: 0 }}>· {e}</p>)}
      <p style={{ fontSize: 12, color: 'var(--sub)', margin: 0 }}>
        상한: 플랜 월 진단 {planLimits.seoAuditsPerMonth}회 · 설정 월 예산 {krw(planLimits.monthlyBudgetKrw)} — 넘으면 서버가 멈춥니다. 견적 기준 {formatDateTime(quote.quotedAt)}
      </p>
    </div>
  );
}
