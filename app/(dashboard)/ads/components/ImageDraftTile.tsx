// app/(dashboard)/ads/components/ImageDraftTile.tsx
// 이미지 시안 1장(설계서 §3.4): 미리보기 · AI 검사 배지 · 다시 만들기 · 640×640 PNG 내려받기.
// 변환·다운로드는 lib/client/square-png가 한다(이 파일에 canvas 없음). 검사 notes는 텍스트 노드로만 보인다.
'use client';

import { useRef, useState } from 'react';
import { IMAGE_SLOT_META, type ImageSlot } from '@/lib/ads/extensions/image-slots';
import { SquarePngError, downloadBlob, toSquarePngBlob } from '@/lib/client/square-png';
import { formatKrw } from '@/lib/api/ads-format';
import type { AdImageCheck } from '@/types/ads';
import type { ReadyImage, SlotState } from '@/hooks/useAdImageDrafts';
import { Notice, info, subText } from './ui';

const FINDINGS: { key: Exclude<keyof AdImageCheck, 'notes'>; label: string }[] = [
  { key: 'hasText', label: '글자·숫자' },
  { key: 'hasLogo', label: '로고·워터마크' },
  { key: 'hasContact', label: '연락처' },
  { key: 'hasBorderOrMargin', label: '테두리·여백' },
  { key: 'isComposite', label: '합성·분할' },
];

const badgeBase = { fontSize: 12, fontWeight: 700, borderRadius: 4, padding: '2px 8px' } as const;

function CheckBadge({ check }: { check: AdImageCheck | null }) {
  if (!check) return <span style={{ ...badgeBase, background: 'var(--n100)', color: 'var(--n500)' }}>검사 불가</span>;
  const found = FINDINGS.filter((f) => check[f.key]);
  if (found.length === 0) return <span style={{ ...badgeBase, background: 'var(--green-100)', color: 'var(--green-700)' }}>검사 통과</span>;
  return <span style={{ ...badgeBase, background: 'var(--amber-100)', color: 'var(--amber-700)' }}>발견: {found.map((f) => f.label).join(', ')}</span>;
}

function DownloadButton({ image, fileName }: { image: ReadyImage; fileName: string }) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lockRef = useRef(false); // 같은 틱 연타 차단(state는 다음 렌더에야 반영) — 파일이 두 번 내려가지 않게
  const run = async () => {
    if (lockRef.current) return;
    lockRef.current = true;
    setWorking(true);
    setError(null);
    try {
      downloadBlob(await toSquarePngBlob(image.dto.b64Png), fileName);
    } catch (e) {
      setError(e instanceof SquarePngError ? e.message : '변환에 실패했습니다.'); // 브라우저 원문 오류는 싣지 않는다
    } finally {
      lockRef.current = false;
      setWorking(false);
    }
  };
  return (
    <>
      <button type="button" className="btn btn-primary" disabled={working} onClick={run}>{working ? '변환 중…' : '640×640 PNG 내려받기'}</button>
      {error && <Notice view={info(error)} tone="error" />}
    </>
  );
}

type Props = { slot: ImageSlot; state: SlotState; busy: boolean; onRecreate: (slot: ImageSlot) => void };

export function ImageDraftTile({ slot, state, busy, onRecreate }: Props) {
  const meta = IMAGE_SLOT_META[slot];
  const image = state.status === 'ready' ? state.image : state.status === 'running' || state.status === 'failed' ? state.previous : undefined;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 12, border: '1px solid var(--border2)', borderRadius: 8 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <b style={{ fontSize: 13 }}>{meta.label}</b>
        {(() => { const sub = meta.kind === 'sublink' ? `이미지형 서브링크 · 링크 이름 '${meta.linkName ?? ''}'` : '파워링크 이미지';
          return <span style={{ ...subText, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={sub}>{sub}</span>; })()}
      </div>
      <div style={{ aspectRatio: '1 / 1', borderRadius: 6, background: 'var(--n100)', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {image ? <img src={image.previewUrl} alt={meta.label} style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: state.status === 'running' ? 0.5 : 1 }} />
          : <span style={subText}>{state.status === 'running' ? '만드는 중…' : state.status === 'skipped' ? '앞선 오류로 만들지 않음' : '아직 없음'}</span>}
      </div>
      {state.status === 'running' && image && <span style={subText}>다시 만드는 중…</span>}
      {state.status === 'failed' && (
        <>
          <Notice view={state.error} />
          <span style={subText}>{state.chargeUnknown ? '과금 여부 확인 불가 — 비용 원장을 확인하세요.' : `이 장에서 기록된 비용 ${formatKrw(state.costKrw)}`}</span>
          {state.previous && <span style={subText}>이전 이미지를 그대로 보여 줍니다.</span>}
        </>
      )}
      {image && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div><CheckBadge check={image.dto.check} /></div>
          {image.dto.check?.notes && <span style={subText}>{image.dto.check.notes}</span>}
          <span style={subText}>AI 검사는 네이버 심사 통과를 보장하지 않습니다. 직접 확인하세요.</span>
        </div>
      )}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        {image && <DownloadButton image={image} fileName={meta.fileName} />}
        {state.status !== 'running' && ( // 빈 칸에서도 필요한 장만 만든다(12-11 대장 요청 — 4장 일괄 생성 강제 제거)
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => onRecreate(slot)}>{image ? '다시 만들기' : '이 장만 만들기'}</button>
        )}
      </div>
    </div>
  );
}
