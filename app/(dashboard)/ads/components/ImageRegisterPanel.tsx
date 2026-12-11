// app/(dashboard)/ads/components/ImageRegisterPanel.tsx — 이미지 시안을 네이버에 등록(12-11, 공식 /ncc/ad-extensions/create).
// 등록 클릭 = 대장 승인(확인창). 상태·호출은 useRegisterImageExtension(이 파일에 fetch 없음). 서버가 640·PNG·5MB·이름·주소를 다시 검사한다.
'use client';

import { useState } from 'react';
import { IMAGE_SLOT_META, type ImageSlot } from '@/lib/ads/extensions/image-slots';
import { errorView } from '@/lib/api/ads-format';
import { useRegisterImageExtension } from '@/hooks/useRegisterImageExtension';
import type { AdMirrorGroupDTO } from '@/types/ads';
import { Notice, info, inputStyle, labelStyle, subText } from './ui';

const SUB: readonly ImageSlot[] = ['sub1', 'sub2', 'sub3'];
const RESULT: Record<string, string> = { created: '등록됨(네이버 검수 대기)', exists: '이미 있음(그대로 둠 — 바꾸려면 네이버에서 지운 뒤 다시)', limit: '그룹 한도(유형별 2개) 초과로 건너뜀', rejected: '네이버가 거절' };

export function ImageRegisterPanel({ groups, ready }: { groups: AdMirrorGroupDTO[]; ready: Partial<Record<ImageSlot, string>> }) {
  const [groupId, setGroupId] = useState(groups[0]?.id ?? '');
  const [links, setLinks] = useState(() => SUB.map((s) => ({ name: IMAGE_SLOT_META[s].linkName ?? '', final: '' })));
  const reg = useRegisterImageExtension();
  const [done, setDone] = useState<string | null>(null);
  if (groups.length === 0) return null;
  const subReady = SUB.every((s) => ready[s]) && links.every((l) => l.name.trim() && l.final.trim());
  const groupName = groups.find((g) => g.id === groupId)?.name ?? '';
  const ask = (what: string) => confirm(`광고그룹 '${groupName}'에 ${what}를 네이버에 등록합니다. 네이버 검수 후 그룹이 켜져 있을 때 광고와 함께 노출됩니다. 계속할까요?`);
  const show = (label: string) => (r: { outcome: { result: string; naverCode?: number } }) =>
    setDone(`${label}: ${RESULT[r.outcome.result] ?? r.outcome.result}${r.outcome.naverCode ? ` (네이버 코드 ${r.outcome.naverCode})` : ''}`);
  const registerSub = () => {
    if (!subReady || !groupId || !ask('이미지형 서브링크(이미지 3장)')) return;
    setDone(null);
    reg.mutate({ groupId, type: 'IMAGE_SUB_LINKS', items: SUB.map((s, i) => ({ ...links[i], source: ready[s] as string })) }, { onSuccess: show('이미지형 서브링크') });
  };
  const registerMain = () => {
    if (!ready.main || !groupId || !ask('파워링크 이미지(1장)')) return;
    setDone(null);
    reg.mutate({ groupId, type: 'POWER_LINK_IMAGE', source: ready.main }, { onSuccess: show('파워링크 이미지') });
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, borderTop: '1px solid var(--border2)', paddingTop: 12 }}>
      <b style={{ fontSize: 13 }}>네이버에 바로 등록</b>
      <label style={labelStyle}>
        <span>광고그룹</span>
        <select style={inputStyle} value={groupId} onChange={(e) => { setGroupId(e.target.value); setDone(null); reg.reset(); }}>
          {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
      </label>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span style={{ ...labelStyle, flexDirection: 'row' }}>이미지형 서브링크 — 링크 이름 6자 이내 · 광고 사이트 안의 주소</span>
        {SUB.map((s, i) => (
          <div key={s} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ ...subText, width: 90 }}>{IMAGE_SLOT_META[s].label}</span>
            <input style={{ ...inputStyle, width: 120 }} value={links[i].name} maxLength={30} aria-label={`${IMAGE_SLOT_META[s].label} 링크 이름`}
              onChange={(e) => setLinks(links.map((l, n) => (n === i ? { ...l, name: e.target.value } : l)))} />
            <input style={{ ...inputStyle, flex: 1, minWidth: 220 }} value={links[i].final} maxLength={500} inputMode="url" placeholder="https://..." aria-label={`${IMAGE_SLOT_META[s].label} 연결 주소`}
              onChange={(e) => setLinks(links.map((l, n) => (n === i ? { ...l, final: e.target.value } : l)))} />
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" className="btn btn-primary" disabled={reg.isPending || !subReady} onClick={registerSub}>{reg.isPending ? '등록 중…' : '이미지형 서브링크 등록'}</button>
        <button type="button" className="btn btn-primary" disabled={reg.isPending || !ready.main} onClick={registerMain}>파워링크 이미지 등록</button>
        <span style={subText}>등록 시 640×640 PNG로 바꿔 보냅니다 · 자체 비용 없음</span>
      </div>
      {reg.error && <Notice view={errorView(reg.error)} />}
      {done && <Notice tone={done.includes('거절') ? 'warn' : 'ok'} view={info(done)} />}
    </div>
  );
}
