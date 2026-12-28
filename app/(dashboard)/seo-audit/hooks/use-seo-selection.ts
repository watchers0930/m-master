// app/(dashboard)/seo-audit/hooks/use-seo-selection.ts
// 화면 선택 상태(재설계 §5.2): 도메인 · 진행 상태의 진단 · 이력에서 고른 진단.
// - activeAuditId: 진행 상태·재개 대상. 이력 최신값으로 시작하고 실행 응답·이력 선택으로만 바뀐다.
// - historyAuditId: 이력에서 직접 고른 진단. 기술 상세만 바꾸고 요약(신선도·주제·기술)은 바꾸지 않는다.
'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SeoAuditDTO } from '@/types/seo';
import type { DomainDTO } from '@/types/visibility';
import { readSelectedDomain, writeSelectedDomain } from '../../components/domain/selected-domain';
import { useAuditHistory } from './use-seo-audit';

/** 딥링크 > 마지막 선택 > 첫 도메인. 소유 목록에 없는 값은 무시한다 */
export function pickDomain(domains: readonly { id: string }[], requested: string | null, saved: string | null): string | null {
  const owned = (id: string | null) => (id && domains.some((d) => d.id === id) ? id : null);
  return owned(requested) ?? owned(saved) ?? domains[0]?.id ?? null;
}

export function useSeoSelection(domains: readonly DomainDTO[], requestedDomainId: string | null) {
  const [domainId, setDomainId] = useState<string | null>(null);
  const [activeAuditId, setActiveAuditId] = useState<string | null>(null);
  const [historyAuditId, setHistoryAuditId] = useState<string | null>(null);

  // 늦게 도착한 다른 도메인의 실행 응답이 선택을 덮지 않도록 현재 도메인을 ref 로 추적한다
  const domainRef = useRef<string | null>(null);
  domainRef.current = domainId;

  useEffect(() => {
    if (domainId || domains.length === 0) return;
    setDomainId(pickDomain(domains, requestedDomainId, readSelectedDomain()));
  }, [domains, domainId, requestedDomainId]);

  const history = useAuditHistory(domainId);
  const audits = useMemo(() => history.data?.pages.flatMap((p) => p.items) ?? [], [history.data]);

  // 아직 정해지지 않았을 때만 이력 최신값을 쓴다
  useEffect(() => {
    if (!activeAuditId && audits.length > 0) setActiveAuditId(audits[0].id);
  }, [audits, activeAuditId]);

  const selectDomain = useCallback((id: string) => {
    setDomainId(id);
    setActiveAuditId(null);
    setHistoryAuditId(null);
    writeSelectedDomain(id);
  }, []);

  /** 실행·재개 응답. 이력에서 고른 바로 그 진단을 재개한 경우에만 이력 선택을 유지한다 */
  const applyAudit = useCallback((audit: SeoAuditDTO) => {
    if (audit.domainId !== domainRef.current) return;
    setActiveAuditId(audit.id);
    setHistoryAuditId((prev) => (prev === audit.id ? prev : null));
  }, []);

  const selectHistory = useCallback((id: string) => {
    setActiveAuditId(id);
    setHistoryAuditId(id);
  }, []);

  const clearHistory = useCallback(() => setHistoryAuditId(null), []);

  return { domainId, activeAuditId, historyAuditId, history, audits, selectDomain, applyAudit, selectHistory, clearHistory };
}
