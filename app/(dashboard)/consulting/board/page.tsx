'use client';

// app/(dashboard)/consulting/board/page.tsx
// 실행 보드 — 진단 근거 → 설정 재검토 → 미리보기·승인 → 결과·전후 비교(minteq 설계 §1.1·F4). 패칭·조립만(≤250줄).
// 표시=components/, 패칭·상태=hooks/, 호출=api.ts. 판정·비용·비교는 서버(lib/board) 책임.
// 광고 계정과 도메인을 잇는 근거가 없어(설계 §9 D3) 광고 항목은 도메인과 섞지 않고 '광고 계정 항목' 섹션에 따로 보인다.

import { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import type { ActionType, BoardItem } from '@/types/board';
import { DomainBar } from '../../components/domain/DomainBar';
import { DEFAULT_MARKET } from '../constants';
import { BoardItemCard } from './components/BoardItemCard';
import { ActionApprovalDialog } from './components/ActionApprovalDialog';
import { BOARD_PANEL_ID, BoardSectionTabs, boardTabId } from './components/BoardSectionTabs';
import { useBoard } from './hooks/use-board';
import { useBoardDomain } from './hooks/use-board-domain';
import { formatDateTime, type BoardSection } from './constants';

function Spinner() {
  return (
    <div className="card" style={{ display: 'flex', justifyContent: 'center', padding: '28px 0' }}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--blue-400)" strokeWidth="2" strokeLinecap="round" style={{ animation: 'spin 1s linear infinite' }}>
        <path d="M21 12a9 9 0 11-6.219-8.56" />
      </svg>
    </div>
  );
}

function BoardContent() {
  const [section, setSection] = useState<BoardSection>('domain');
  const [approving, setApproving] = useState<{ item: BoardItem; actionType: ActionType } | null>(null);
  const dom = useBoardDomain();
  const board = useBoard(section, dom.selectedId);
  const items = useMemo(() => board.data?.pages.flatMap((p) => p.items) ?? [], [board.data]);
  const generatedAt = board.data?.pages[0]?.generatedAt ?? null;
  const itemDomainId = section === 'domain' ? dom.selectedId : null;

  const selectDomain = (id: string) => {
    dom.select(id);
    setApproving(null);
  };

  return (
    <>
      <BoardSectionTabs value={section} onChange={(s) => { setSection(s); setApproving(null); }} />

      <div role="tabpanel" id={BOARD_PANEL_ID} aria-labelledby={boardTabId(section)} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {section === 'domain' && (
          <DomainBar
            label="보드 대상 도메인"
            domains={dom.domains}
            loading={dom.domainsQuery.isPending}
            error={dom.domainsQuery.error?.message ?? null}
            selectedId={dom.selectedId}
            defaultMarket={dom.selected?.market ?? DEFAULT_MARKET}
            onSelect={selectDomain}
            onRetry={() => dom.domainsQuery.refetch()}
            onCreated={(d) => selectDomain(d.id)}
            search={dom.search}
            onSearch={dom.setSearch}
            hasMore={!!dom.domainsQuery.hasNextPage}
            fetchingMore={dom.domainsQuery.isFetchingNextPage}
            onLoadMore={() => dom.domainsQuery.fetchNextPage()}
          />
        )}
        {section === 'ads' && (
          <p style={{ fontSize: 12, color: 'var(--sub)', margin: 0 }}>
            광고 계정 단위 항목입니다. 광고 계정과 도메인의 연결 근거가 없어 도메인별로 나누지 않습니다.
          </p>
        )}

        {section === 'domain' && !dom.selectedId ? null : board.isPending ? (
          <Spinner />
        ) : board.isError ? (
          <div className="card" style={{ textAlign: 'center', padding: '28px 20px' }}>
            <p role="alert" style={{ fontSize: 12.5, color: '#dc2626' }}>보드를 불러오지 못했습니다.</p>
            <p style={{ fontSize: 11.5, color: 'var(--sub)', marginTop: 4 }}>{board.error.message}</p>
            <button type="button" className="btn btn-ghost" style={{ marginTop: 12 }} onClick={() => board.refetch()}>다시 조회</button>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--sub)' }}>
              <span>{items.length}{board.hasNextPage ? '+' : ''}개 항목 · 기준 {formatDateTime(generatedAt)}</span>
              <button type="button" className="btn btn-ghost" style={{ marginLeft: 'auto' }} disabled={board.isFetching} onClick={() => board.refetch()}>
                {board.isFetching ? '새로 고치는 중…' : '새로 고침'}
              </button>
            </div>
            {items.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', padding: '28px 20px' }}>
                <p style={{ fontSize: 12.5, color: 'var(--sub)' }}>지금 검토할 항목이 없습니다.</p>
                {section === 'domain' && (
                  <p style={{ fontSize: 11.5, color: 'var(--sub)', marginTop: 4 }}>
                    SEO 진단 결과가 없으면 항목도 없습니다. <Link href={`/seo-audit${dom.selectedId ? `?domainId=${encodeURIComponent(dom.selectedId)}` : ''}`} style={{ color: 'var(--blue-400)' }}>SEO 진단으로 이동</Link>
                  </p>
                )}
              </div>
            ) : (
              items.map((it) => (
                <BoardItemCard key={it.key} item={it} domainId={itemDomainId}
                  onApprove={(item, actionType) => setApproving({ item, actionType })}
                  onRefresh={() => board.refetch()} />
              ))
            )}
            {board.hasNextPage && (
              <div style={{ textAlign: 'center' }}>
                <button type="button" className="btn btn-ghost" disabled={board.isFetchingNextPage} onClick={() => board.fetchNextPage()}>
                  {board.isFetchingNextPage ? '불러오는 중…' : '항목 더 보기'}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {approving && (
        <ActionApprovalDialog
          key={`${approving.item.key}:${approving.actionType}`}
          itemKey={approving.item.key}
          itemTitle={approving.item.title}
          actionType={approving.actionType}
          domainId={itemDomainId}
          onClose={() => setApproving(null)}
        />
      )}
    </>
  );
}

export default function ConsultingBoardPage() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>실행 보드</h1>
          <p style={{ fontSize: 12, color: 'var(--sub)', marginTop: 2 }}>
            진단 근거를 보고 설정을 다시 검토한 뒤, 승인한 것만 실행합니다. 실행 전 대상·변경·비용을 모두 확인합니다.
          </p>
        </div>
        <Link href="/consulting" className="btn btn-ghost" style={{ marginLeft: 'auto' }}>컨설팅 리포트로</Link>
      </div>
      <Suspense fallback={<Spinner />}><BoardContent /></Suspense>
    </div>
  );
}
