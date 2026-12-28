// app/(dashboard)/consulting/hooks/use-report-generation.ts
// 전략 리포트 생성 흐름: 예산 입력 상태 → 요청 본문 → POST → 응답·오류 분기. 표시 마크업은 담지 않는다.
// 멱등은 서버가 inputSnapshotHash 로 관리 → 동일 본문을 재전송하면 서버가 재사용/충돌 처리(§6.2).
//   · 200/201 completed → onReport(리포트)
//   · 409 generation_in_progress(+reportId) → onPendingReport(reportId, domainId) 후 폴링으로 완료 추적
//   · generation_uncertain(+reportId) → onPendingReport 로 미확정 상세 연결(무과금 GET 확인·운영자 정산 안내, 재시도 없음 §6.3)
//   · 그 외(data_required 포함) → error 로 돌려주고 화면이 안내한다(§3.3·§6.6)
'use client';

import { useState } from 'react';
import type { ConsultingReportDTO, Currency, Market, MonthlyBudgetInput } from '../types';
import { ConsultingApiError, type CreateReportBody } from '../api';
import { MARKET_CURRENCY } from '../constants';
import { useCreateReport } from './use-consulting';

/** 예산 입력 해석. 빈 입력 = null(비율만 제안), 해석할 수 없으면 'invalid'. 상한·통화의 최종 검증은 서버가 한다 */
export function parseBudget(text: string, currency: Currency): MonthlyBudgetInput | null | 'invalid' {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const digits = trimmed.replace(/,/g, '');
  // Number('') 은 0 이다 — ',' 만 입력한 것을 예산 0 으로 보내지 않도록 숫자가 있는지 먼저 본다.
  if (!/^\d+$/.test(digits)) return 'invalid';
  const amount = Number(digits);
  return Number.isSafeInteger(amount) ? { amount, currency } : 'invalid';
}

interface Args {
  domainId: string;
  market: Market;
  canWrite: boolean;
  /** 생성/재사용 완료 리포트 반영 */
  onReport: (report: ConsultingReportDTO) => void;
  /**
   * 동일 입력이 이미 생성 중이거나 비용 미확정인 기존 리포트로 전환.
   * 요청 당시 domainId 를 함께 넘겨, 도메인 전환 뒤 늦게 도착한 응답이 다른 도메인 화면을 덮지 않게 한다(§7).
   */
  onPendingReport: (reportId: string, domainId: string) => void;
}

export function useReportGeneration({ domainId, market, canWrite, onReport, onPendingReport }: Args) {
  const createM = useCreateReport();
  const [amountText, setAmountText] = useState('');
  const [error, setError] = useState<ConsultingApiError | null>(null);

  const currency = MARKET_CURRENCY[market];
  const busy = createM.isPending;

  const generate = async () => {
    if (!canWrite || busy) return;
    setError(null);

    const budget = parseBudget(amountText, currency);
    if (budget === 'invalid') {
      setError(new ConsultingApiError(400, 'bad_request', '예산은 0 이상의 정수로 입력해 주세요.'));
      return;
    }
    const body: CreateReportBody = { domainId, market, ...(budget ? { monthlyMarketingBudget: budget } : {}) };

    try {
      onReport(await createM.mutateAsync(body));
    } catch (e) {
      if (!(e instanceof ConsultingApiError)) {
        setError(new ConsultingApiError(0, 'unknown', '요청을 처리하지 못했습니다.'));
        return;
      }
      // 이미 생성 중·비용 미확정이면 오류가 아니라 기존 리포트로 연결한다(중복 생성 아님).
      if ((e.code === 'generation_in_progress' || e.code === 'generation_uncertain') && e.reportId) {
        onPendingReport(e.reportId, domainId);
        return;
      }
      setError(e);
    }
  };

  return { amountText, setAmountText, currency, busy, error, generate };
}
