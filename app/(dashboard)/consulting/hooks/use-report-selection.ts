// app/(dashboard)/consulting/hooks/use-report-selection.ts
// 표시할 AI 리포트 선택(설계 규칙 §5.2). 사용자가 고른 selectedId 만 상태로 두고, 기본값(최신 완료)은 매번 계산한다.
// 기본값을 effect 로 저장하면 최신 실패 시도가 완료 리포트를 가리거나 이전 도메인의 값이 남는다.
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ConsultingReportDTO, ReportPins } from '../types';

export function resolveReportId(selectedId: string | null, pins: ReportPins | null | undefined): string | null {
  return selectedId ?? pins?.latestCompleted?.id ?? null;
}

interface Args {
  domainId: string | null;
  requestedDomainId: string | null; // ?domainId=
  requestedReportId: string | null; // ?reportId=
  pins: ReportPins | null | undefined;
}

export function useReportSelection({ domainId, requestedDomainId, requestedReportId, pins }: Args) {
  // 딥링크 ?reportId= — 선택 도메인 소유가 아니면 서버가 404 로 답하고 화면이 안내한다.
  const [selectedId, setSelectedId] = useState<string | null>(requestedReportId);

  // 도메인과 리포트 파라미터는 하나의 주소다. 둘 중 하나만 바뀌어도 이전 선택을 버리고 새 주소의 리포트를 적용한다.
  // 따로 처리하면 리포트 ID 가 같은 채 도메인만 바뀔 때 딥링크를 잃는다. 화면에서 직접 고른 도메인은 clear() 로 비운다.
  const applied = useRef({ requestedDomainId, requestedReportId });
  useEffect(() => {
    const prev = applied.current;
    if (prev.requestedDomainId === requestedDomainId && prev.requestedReportId === requestedReportId) return;
    applied.current = { requestedDomainId, requestedReportId };
    setSelectedId(requestedReportId);
  }, [requestedDomainId, requestedReportId]);

  // 생성 응답은 늦게 올 수 있다. 요청 당시 도메인이 지금 도메인과 다르면 버린다.
  const currentDomain = useRef(domainId);
  useEffect(() => { currentDomain.current = domainId; }, [domainId]);

  const acceptPending = useCallback((reportId: string, fromDomainId: string) => {
    if (fromDomainId === currentDomain.current) setSelectedId(reportId);
  }, []);
  const acceptReport = useCallback((r: ConsultingReportDTO) => acceptPending(r.id, r.domainId), [acceptPending]);
  const clear = useCallback(() => setSelectedId(null), []);

  return { activeId: resolveReportId(selectedId, pins), select: setSelectedId, clear, acceptReport, acceptPending };
}
