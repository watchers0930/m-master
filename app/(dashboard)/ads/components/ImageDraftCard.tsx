// app/(dashboard)/ads/components/ImageDraftCard.tsx
// 이미지 확장소재 시안 영역(설계서 §3.4): 비용·저장 안내 · 4장 만들기 · 진행 표시 · 타일 4개.
// 상태·호출은 useAdImageDrafts가 한다(이 파일에 fetch 없음). 시안은 저장하지 않는다 — 내려받거나 ImageRegisterPanel로 네이버에 바로 등록한다.
'use client';

import { IMAGE_SLOTS, IMAGE_SLOT_META } from '@/lib/ads/extensions/image-slots';
import { formatKrw } from '@/lib/api/ads-format';
import { useAdImageDrafts } from '@/hooks/useAdImageDrafts';
import type { AdMirrorGroupDTO } from '@/types/ads';
import { ImageDraftTile } from './ImageDraftTile';
import { ImageRegisterPanel } from './ImageRegisterPanel';
import { Notice, info, subText } from './ui';

export function ImageDraftCard({ groups }: { groups: AdMirrorGroupDTO[] }) {
  const { slots, busy, progress, confirmedKrw, unknownCharges, createAll, recreate } = useAdImageDrafts();
  const ready = Object.fromEntries(IMAGE_SLOTS.flatMap((s) => { const st = slots[s]; return st.status === 'ready' ? [[s, st.image.dto.b64Png]] : []; }));
  const started = IMAGE_SLOTS.some((s) => slots[s].status !== 'empty');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <b style={{ fontSize: 13 }}>AI로 이미지 시안 만들기</b>
      <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 2, ...subText }}>
        <li>주제: {IMAGE_SLOTS.map((s) => IMAGE_SLOT_META[s].label).join(' · ')}</li>
        <li>예상 약 400원(1장 다시 만들기 약 100원), AI 검사 비용이 조금 더 들 수 있습니다.</li>
        <li>시안은 저장되지 않습니다. 새로고침하거나 화면을 떠나면 사라집니다(내려받은 파일은 기기에 남습니다).</li>
      </ul>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-teal" disabled={busy} onClick={() => void createAll()}>
          {busy && progress ? `${Math.min(progress.done + 1, progress.total)}/${progress.total} 만드는 중…` : started ? '4장 모두 다시 만들기' : '이미지 시안 4장 만들기'}
        </button>
        {started && (
          <span style={subText}>
            이 화면에서 기록된 비용 {formatKrw(confirmedKrw)}{unknownCharges > 0 && ` · 과금 확인 불가 ${unknownCharges}건 미포함(실제 비용은 더 클 수 있음)`}
          </span>
        )}
      </div>
      {unknownCharges > 0 && <Notice tone="warn" view={info(`과금 여부를 확인할 수 없는 요청이 ${unknownCharges}건 있습니다. 위 비용은 이 건들을 빼고 센 금액입니다. 자동으로 다시 시도하지 않았습니다. 다시 만들기 전에 비용 원장을 확인하세요.`)} />}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
        {IMAGE_SLOTS.map((s) => <ImageDraftTile key={s} slot={s} state={slots[s]} busy={busy} onRecreate={(slot) => void recreate(slot)} />)}
      </div>
      {started && <ImageRegisterPanel groups={groups} ready={ready} />}
    </div>
  );
}
