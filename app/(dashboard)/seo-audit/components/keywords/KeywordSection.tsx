// app/(dashboard)/seo-audit/components/keywords/KeywordSection.tsx
// 현재 주제의 키워드 → 최신 순위 → (접힘) 이전 진단 키워드 → (접힘) 지난 순위 기록. 접힌 목록은 처음 열 때 조회한다.
// 도메인이 바뀌면 부모가 key 로 다시 만들어 선택·입력·멱등키를 비운다.
'use client';

import { useState } from 'react';
import type { SeoAuditDTO, TopicOverview } from '@/types/seo';
import { CollapsibleSection } from '../../../components/CollapsibleSection';
import { useKeywordActions } from '../../hooks/use-keyword-actions';
import { useKeywordLists } from '../../hooks/use-keyword-lists';
import { TOPIC_UNKNOWN, countText, topicBasisText } from '../../seo-text';
import { KeywordRankingTable } from '../KeywordRankingTable';
import { KeywordActions } from './KeywordActions';
import { KeywordTable } from './KeywordTable';

interface Props {
  domainId: string;
  /** 요약의 주제 블록. 아직 없거나 실패면 null */
  topic: TopicOverview | null;
  canWrite: boolean;
  onAudit: (audit: SeoAuditDTO) => void;
}

const hint = { padding: '10px 16px', fontSize: 12, color: 'var(--sub)', lineHeight: 1.6 } as const;

export function KeywordSection({ domainId, topic, canWrite, onAudit }: Props) {
  const [previousOpen, setPreviousOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const { current, previous, latest, history, rows, basisId, mismatch } = useKeywordLists({ domainId, previousOpen, historyOpen });
  const canRun = canWrite && !mismatch; // 목록 기준이 어긋나면 리서치·순위 갱신(유료)을 막는다

  // 선택은 두 표가 공유한다
  const actions = useKeywordActions({ domainId, rows, basisId, canWrite: canRun, onAudit });
  const table = { selected: actions.selected, onToggle: actions.toggle };

  const basis = current.first?.basis ?? null;
  const counts = current.first?.counts ?? null;
  const unknownTopic = !!current.first && !basis;

  return (
    <section aria-labelledby="seo-keywords-title" className="seo-columns-host" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <h2 id="seo-keywords-title" className="seo-heading">키워드와 순위</h2>
      <div className="seo-columns">
        <div className="card">
          <div className="card-head">
            <h3 className="card-title">현재 주제의 키워드</h3>
            {counts && <span style={{ fontSize: 12, color: 'var(--sub)' }}>전체 {countText(counts.total)} · 기회 {countText(counts.opportunities)} · 불러온 {countText(current.items.length)}</span>}
          </div>
          <KeywordActions actions={actions} canWrite={canRun} hasRows={rows.length > 0} />
          {basis && (
            <p style={hint}>
              {topicBasisText(basis)}{basis.seedKeywords.length > 0 && ` · 주제 ${basis.seedKeywords.join(', ')}`}. 그 진단에서 함께 나온 키워드이며 주제와의 관련성을 보증하지 않습니다. 키워드 리서치로 넣은 새 주제는 이 기준을 바꾸지 않습니다.
            </p>
          )}
          <KeywordTable
            caption="현재 주제의 키워드" list={current} {...table}
            empty={unknownTopic ? `${TOPIC_UNKNOWN} — 주제를 기록한 전체 진단이 없습니다. 저장된 키워드는 아래 ‘이전 진단 키워드’에 있습니다.` : '기준 진단에서 나온 키워드가 0개입니다.'}
          />
        </div>

        <div className="card">
          <div className="card-head">
            <h3 className="card-title">현재 주제의 최신 순위</h3>
            <span style={{ fontSize: 12, color: 'var(--sub)' }}>키워드·엔진·기기·출처별 1건 · 한국 시간</span>
          </div>
          <KeywordRankingTable
            caption="현재 주제 키워드의 최신 순위" list={latest}
            empty={unknownTopic ? TOPIC_UNKNOWN : '측정한 순위 기록이 없습니다. 키워드를 선택해 순위를 갱신하면 기록됩니다.'}
          />
        </div>
      </div>

      <CollapsibleSection
        id="seo-previous-keywords" title="이전 진단 키워드(주제와 무관할 수 있음)" open={previousOpen} onOpenChange={setPreviousOpen}
        summary={topic ? `${countText(topic.previous.total)} · 기회 ${countText(topic.previous.opportunities)}` : undefined}
      >
        <div className="card"><KeywordTable caption="이전 진단 키워드" list={previous} empty="이전 진단 키워드가 없습니다." {...table} /></div>
      </CollapsibleSection>

      <CollapsibleSection id="seo-ranking-history" title="지난 순위 기록(최근 30일)" open={historyOpen} onOpenChange={setHistoryOpen}>
        <div className="card"><KeywordRankingTable caption="최근 30일 순위 기록" list={history} empty="최근 30일 안에 측정한 순위 기록이 없습니다." /></div>
      </CollapsibleSection>
    </section>
  );
}
