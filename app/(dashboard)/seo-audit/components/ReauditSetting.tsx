// app/(dashboard)/seo-audit/components/ReauditSetting.tsx
// 6-5 정기 SEO 재진단(기본 꺼짐): 주기를 고르면 그 주기마다 직전 전체·키워드 진단과 같은 설정으로 다시 진단한다.
// 비용이 드는 기능이라 켜기 전에 서버 견적(GET /api/seo/reaudit/quote — 검증된 단가 기준)과 상한을 보여 주고 확인을 받는다.
// 하드코딩 실측 금액은 쓰지 않는다(minteq 설계 F11·§3.5). 상한 = 설정 월 예산 + 플랜 월 진단 수(서버가 막는다).
// 견적 응답을 받아 보여 준 뒤에만 켤 수 있다. 조회 실패·갱신 중에는 켜기를 막고 다시 조회를 제공한다.
// 견적에 확인되지 않은 비용(비용 미확인 도메인·50개 초과)이 있으면 그 사실을 따로 확인받아야 켤 수 있다.
'use client';

import { useState } from 'react';
import { useSeoReaudit } from '../hooks/use-seo-reaudit';
import { useReauditQuote } from '../hooks/use-reaudit-quote';
import { ReauditQuoteTable, quoteHasUnknownCost } from './ReauditQuoteTable';
import { SECTION_IDS } from '../hooks/use-run-section';
import type { ReauditDays } from '../api';

const OPTIONS: { value: ReauditDays; label: string }[] = [
  { value: null, label: '끔' },
  { value: 7, label: '매주' },
  { value: 14, label: '2주마다' },
  { value: 30, label: '매달' },
];
const labelOf = (v: ReauditDays) => OPTIONS.find((o) => o.value === v)?.label ?? '';

export function ReauditSetting() {
  const { query, save } = useSeoReaudit();
  const current = query.data?.days ?? null;
  // 켜기·주기 변경 확인 대기 중인 값(undefined = 확인창 닫힘). 끄기는 비용이 없어 바로 저장한다.
  const [pending, setPending] = useState<ReauditDays | undefined>(undefined);
  const [showQuote, setShowQuote] = useState(false);
  const quote = useReauditQuote(pending !== undefined || showQuote);
  // 지금 화면의 견적이 유효한 응답일 때만 — 갱신 실패 시 react-query 가 이전 data 를 남기므로 isError 를 함께 본다.
  const quoteShown = !!quote.data && !quote.isError && !quote.isFetching;
  const needsCostAck = !!quote.data && quoteHasUnknownCost(quote.data);
  // 비용 미확인 확인은 그 견적(quotedAt)에만 유효 — 견적이 새로 오면 다시 확인받는다.
  const [costAckAt, setCostAckAt] = useState<string | null>(null);
  const costAcked = !needsCostAck || (!!quote.data && costAckAt === quote.data.quotedAt);
  const canConfirm = quoteShown && costAcked;

  const pick = (v: ReauditDays) => {
    if (v === current || save.isPending) return;
    setCostAckAt(null);
    if (v === null) { setPending(undefined); save.mutate(null); return; }
    setPending(v);
  };
  const confirmOn = () => {
    if (pending === undefined || !canConfirm) return;
    save.mutate(pending, { onSuccess: () => setPending(undefined) });
  };
  const quoteOpen = pending !== undefined || showQuote;

  return (
    <div id={SECTION_IDS.reaudit} tabIndex={-1} role="group" aria-label="정기 재진단 설정" className="card seo-target" style={{ display: 'grid', gap: 10, padding: '16px 20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 13.5 }}>정기 재진단</strong>
        <div role="radiogroup" aria-label="정기 재진단 주기" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {OPTIONS.map((o) => (
            <button key={String(o.value)} type="button" role="radio" aria-checked={current === o.value}
              className={current === o.value ? 'btn btn-teal' : 'btn btn-ghost'} disabled={query.isPending || save.isPending} onClick={() => pick(o.value)}>
              {o.label}
            </button>
          ))}
        </div>
      </div>
      <p style={{ fontSize: 12, color: 'var(--sub)', margin: 0, lineHeight: 1.5 }}>
        직전 전체·키워드 진단과 같은 설정으로 자동으로 다시 진단해 순위·검색량 변화를 쌓습니다. 한 번도 진단하지 않은 도메인은 먼저 직접 진단하세요.
        {' '}켜면 주기마다 도메인별로 유료 진단이 실행되며, 플랜 월 진단 수·설정 월 예산을 넘으면 멈춥니다. 끄면 새 유료 진단은 멈추고 이미 시작된 진단의 결과 수거만 이어집니다.
        {pending === undefined && (
          <> <button type="button" className="btn btn-ghost" style={{ padding: '0 6px', fontSize: 12 }} onClick={() => setShowQuote((v) => !v)}>{showQuote ? '예상 비용 닫기' : '예상 비용 보기'}</button></>
        )}
      </p>

      {quoteOpen && (
        <div style={{ display: 'grid', gap: 10, border: '1px solid var(--border2)', borderRadius: 8, padding: 12 }}>
          {pending !== undefined && <strong style={{ fontSize: 12.5 }}>정기 재진단을 &apos;{labelOf(pending)}&apos;로 켭니다 — 1회 예상 비용을 확인하세요</strong>}
          {quote.isPending ? (
            <p style={{ fontSize: 12, color: 'var(--sub)', margin: 0 }}>예상 비용을 계산하는 중…</p>
          ) : quote.isError ? (
            <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <p style={{ fontSize: 12, color: '#dc2626', margin: 0 }}>
                예상 비용을 불러오지 못했습니다: {(quote.error as Error).message}{pending !== undefined && ' — 비용을 확인해야 켤 수 있습니다.'}
              </p>
              <button type="button" className="btn btn-ghost" style={{ padding: '0 8px', fontSize: 12 }} disabled={quote.isFetching} onClick={() => quote.refetch()}>
                {quote.isFetching ? '다시 조회 중…' : '다시 조회'}
              </button>
            </div>
          ) : quote.data ? (
            <ReauditQuoteTable quote={quote.data} />
          ) : null}
          {pending !== undefined && quoteShown && needsCostAck && quote.data && (
            <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5, color: 'var(--amber-700)' }}>
              <input type="checkbox" checked={costAcked} disabled={save.isPending}
                onChange={(e) => setCostAckAt(e.target.checked && quote.data ? quote.data.quotedAt : null)} />
              확인되지 않은 비용이 있어 실제 비용이 위 금액보다 클 수 있음을 확인했습니다(월 예산·진단 수 상한에서 서버가 멈춥니다).
            </label>
          )}
          {pending !== undefined && (
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-ghost" disabled={save.isPending} onClick={() => { setPending(undefined); setCostAckAt(null); }}>취소</button>
              <button type="button" className="btn btn-teal" disabled={save.isPending || !canConfirm} onClick={confirmOn}>
                {save.isPending ? '저장 중…' : `${labelOf(pending)} 켜기`}
              </button>
            </div>
          )}
        </div>
      )}
      {(query.isError || save.isError) && <p role="alert" style={{ fontSize: 12, color: '#dc2626', margin: 0 }}>{((save.error ?? query.error) as Error)?.message}</p>}
    </div>
  );
}
