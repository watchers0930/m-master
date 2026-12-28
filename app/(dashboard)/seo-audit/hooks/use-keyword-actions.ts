// app/(dashboard)/seo-audit/hooks/use-keyword-actions.ts
// 키워드 리서치(scope=research)·선택 순위 갱신(scope=ranking) — 둘 다 과금. 선택·입력·멱등키를 소유한다.
// - 순위 갱신의 실제 계약은 keywordIds × engines(곱)다. 10 초과는 전송 전에 막는다.
// - runKey 는 '같은 입력의 불확실한 재시도'엔 재사용하고 확인된 실행 뒤에만 새로 발급한다(중복 과금 방지).
// - 결과 DTO 는 onAudit 으로 올려 진행 상태(폴링·재개)에 연결한다.
'use client';

import { useMemo, useState } from 'react';
import type { SeoAuditDTO, SeoKeywordDTO } from '@/types/seo';
import { canonicalSeeds, parseSeedKeywords, seedListIssue } from '@/lib/seo/seed-keywords';
import { errorText } from '../api';
import { useResearchKeywords } from './use-seo-keywords';
import { useRefreshRankings } from './use-seo-rankings';

export const MAX_COMBO = 10; // 서버 계약: 키워드 × 엔진 최대 10

type Attempt = { signature: string; runKey: string } | null;
// 불확실한 재시도용 멱등키는 도메인별로 보관한다 — 부품이 도메인 전환으로 다시 만들어져도(A→B→A) 같은 입력은 같은 키로 재시도한다.
// 도메인끼리는 키를 공유하지 않는다. 확인된 실행 뒤에는 지운다(아래 null 대입).
const attempts = new Map<string, Attempt>();
export const attemptSlot = (key: string) => ({
  get current(): Attempt { return attempts.get(key) ?? null; },
  set current(value: Attempt) { if (value) attempts.set(key, value); else attempts.delete(key); },
});

interface Options {
  domainId: string;
  /** 현재·이전 표에 불러온 행 전체. 여기 없는 ID 는 제출하지 않는다 */
  rows: SeoKeywordDTO[];
  /** 현재 주제의 기준 진단. null = 기준 없음, undefined = 아직 모름 */
  basisId?: string | null;
  canWrite: boolean;
  onAudit: (audit: SeoAuditDTO) => void;
}

export function useKeywordActions({ domainId, rows, basisId, canWrite, onAudit }: Options) {
  const researchM = useResearchKeywords();
  const refreshM = useRefreshRankings();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [researchText, setResearchText] = useState('');
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const researchAttempt = useMemo(() => attemptSlot(`${domainId}:research`), [domainId]);
  const refreshAttempt = useMemo(() => attemptSlot(`${domainId}:refresh`), [domainId]);

  // 기준 진단이 바뀌면 행이 두 표 사이를 옮겨 다닌다. 보이지 않게 남은 선택이 과금 요청에 섞이지 않도록 비운다.
  // 멱등키는 지우지 않는다 — 같은 키워드를 다시 골라 재시도하면 같은 실행이어야 한다.
  const [seenBasis, setSeenBasis] = useState(basisId);
  if (basisId !== undefined && basisId !== seenBasis) {
    setSeenBasis(basisId);
    if (seenBasis !== undefined && selected.size > 0) {
      setSelected(new Set());
      setMessage({ text: '기준 진단이 바뀌어 선택을 비웠습니다. 키워드를 다시 선택해 주세요.', ok: true });
    }
  }

  const busy = researchM.isPending || refreshM.isPending;
  // 두 표의 갱신 시점이 엇갈리면 같은 행이 양쪽에 있을 수 있다 → ID 로 한 번만 센다
  const selectedRows = useMemo(() => [...new Map(rows.filter((k) => selected.has(k.id)).map((k) => [k.id, k])).values()], [rows, selected]);
  const engines = useMemo(() => Array.from(new Set(selectedRows.map((k) => k.engine))), [selectedRows]);
  const comboCount = selectedRows.length * engines.length;
  const overLimit = comboCount > MAX_COMBO;

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };

  const research = async () => {
    if (!canWrite || busy) return;
    const list = parseSeedKeywords(researchText);
    const issue = seedListIssue(list);
    if (issue) return setMessage({ text: issue, ok: false });
    setMessage(null);

    const signature = JSON.stringify({ domainId, list: canonicalSeeds(list) }); // 서버와 같은 기준(중복·순서 무시)
    if (researchAttempt.current?.signature !== signature) researchAttempt.current = { signature, runKey: crypto.randomUUID() };
    const { runKey } = researchAttempt.current;

    try {
      const audit = await researchM.mutateAsync({ domainId, runKey, keywords: list.length ? list : undefined });
      researchAttempt.current = null; // 확인된 실행 → 다음엔 새 키
      setResearchText('');
      setMessage({ text: '리서치를 시작했습니다. 아래 진행 상태에서 수집을 확인·재개할 수 있습니다.', ok: true });
      onAudit(audit);
    } catch (err) {
      setMessage({ text: errorText(err) ?? '', ok: false });
    }
  };

  const refresh = async () => {
    if (!canWrite || busy || selectedRows.length === 0 || overLimit) return;
    const keywordIds = selectedRows.map((k) => k.id);
    setMessage(null);

    const signature = JSON.stringify({ domainId, keywordIds: [...keywordIds].sort(), engines: [...engines].sort() });
    if (refreshAttempt.current?.signature !== signature) refreshAttempt.current = { signature, runKey: crypto.randomUUID() };
    const { runKey } = refreshAttempt.current;

    try {
      const audit = await refreshM.mutateAsync({ domainId, runKey, keywordIds, engines });
      refreshAttempt.current = null;
      setSelected(new Set());
      setMessage({ text: '선택한 키워드의 순위 갱신을 시작했습니다. 아래 진행 상태에서 확인하세요.', ok: true });
      onAudit(audit);
    } catch (err) {
      setMessage({ text: errorText(err) ?? '', ok: false });
    }
  };

  return {
    selected, toggle, selectedCount: selectedRows.length, engines, comboCount, overLimit,
    researchText, setResearchText, research, researching: researchM.isPending,
    refresh, refreshing: refreshM.isPending, busy, message,
  };
}

export type KeywordActionsState = ReturnType<typeof useKeywordActions>;
