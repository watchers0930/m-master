'use client';

// 인기 페이지 — 경로 기준 조회수 순위. 경로와 제목은 외부에서 조작할 수 있는 값이라 글자로만 보여준다(링크 없음).
import { Ga4BlockView } from '@/components/ga4/Ga4BlockState';
import type { PageRow, VisitorPages, VisitorsData } from '@/types/visitors';
import { Ga4Meta } from '../../analytics/components/BlockMeta';
import { SectionCard } from '../../analytics/components/SectionCard';
import { NO_RECORD, num } from '../visitors-text';
import { Note, VisitTable } from './VisitTable';

function PageName({ row }: { row: PageRow }) {
  return (
    <>
      <div style={{ fontWeight: 700 }}>{row.path}</div>
      <div style={{ fontSize: 11, fontWeight: 400, color: 'var(--sub)' }}>
        {row.title ?? '제목 기록 없음'}
        {row.titleCount > 1 && <div>제목 {num(row.titleCount)}개 중 조회가 가장 많은 것</div>}
      </div>
    </>
  );
}

function Pages({ data }: { data: VisitorPages }) {
  if (data.rows.length === 0) return <Note>{NO_RECORD}</Note>;
  return (
    <>
      <VisitTable
        caption="페이지별 조회수와 세션" minWidth={280} columns={['페이지', '조회수', '세션']}
        rows={data.rows.map((row) => ({ key: row.path, head: <PageName row={row} />, cells: [num(row.views), num(row.sessions)] }))}
      />
      <Note>전체 {num(data.pathCount)}개 경로, 조회 {num(data.totalViews)}회 · 표시하지 않은 조회 {num(data.otherViews)}회</Note>
      <Note>한 세션이 여러 페이지를 보므로 세션을 더한 값은 전체 세션과 다릅니다.</Note>
    </>
  );
}

export function TopPagesTable({ data, onRetry }: { data: VisitorsData; onRetry: () => void }) {
  return (
    <SectionCard title="인기 페이지" desc="조회수가 많은 순 20개까지">
      <Ga4BlockView block={data.pages} onRetry={onRetry} render={(pages) => <Pages data={pages} />} />
      <Ga4Meta block={data.pages} range={data.scope.current} />
    </SectionCard>
  );
}
