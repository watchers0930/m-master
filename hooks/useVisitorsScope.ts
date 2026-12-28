// hooks/useVisitorsScope.ts — 방문자 분석의 조회 범위(기간·도메인·내부 화면 제외). 저장하지 않는다(새로 열면 기본값).
'use client';

import { useState } from 'react';
import type { VisitorPeriod } from '@/types/visitors';

export function useVisitorsScope() {
  const [period, setPeriod] = useState<VisitorPeriod>('30d');
  const [domainId, setDomainId] = useState<string | null>(null); // null = 서버 기본 GA4 도메인
  const [excludeInternal, setExcludeInternal] = useState(true);
  return { period, setPeriod, domainId, setDomainId, excludeInternal, setExcludeInternal };
}

export type VisitorsScope = ReturnType<typeof useVisitorsScope>;
