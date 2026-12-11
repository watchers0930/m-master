// app/(dashboard)/ads/components/ImageGuide.tsx
// 이미지 확장소재 안내(3.6단계 → 이미지 시안). MINTEQ가 시안을 만들고, 내려받거나 네이버에 바로 등록한다(12-11 — 공식 /ncc/ad-extensions/create, ImageRegisterPanel).
// '이 기능의 출력 규격'(정확히 640×640 PNG, 5MB 이하)과 '네이버 허용 범위'를 구분해 보인다. 규격은 네이버 공식 안내(2026-11-26 확인, 출처 링크).
import type { AdMirrorGroupDTO } from '@/types/ads';
import { ImageDraftCard } from './ImageDraftCard';

const ITEMS: { title: string; lines: string[]; href: string }[] = [
  {
    title: '파워링크 이미지',
    lines: ['네이버 허용 범위: 정사각형(1:1) · 최소 640×640 ~ 최대 2000×2000 · 5MB 이하 · JPG·PNG·BMP', '로고·글자·테두리·여백·전화번호·주소가 들어간 이미지는 안 됩니다', '광고그룹당 2개까지 · 같은 키워드의 다른 광고와 같은 이미지는 안 됩니다'],
    href: 'https://ads.naver.com/adguide/1209',
  },
  {
    title: '이미지형 서브링크',
    lines: ['서로 다른 이미지 정확히 3장 · 링크 이름 6자 이내 · 광고 사이트 안의 페이지만', '네이버 허용 범위: 정사각형(1:1) · 최소 640×640'],
    href: 'https://ads.naver.com/adguide/1210',
  },
];

export function ImageGuide({ groups }: { groups: AdMirrorGroupDTO[] }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 13 }}>
      <b>이미지 확장소재 — 시안을 만들어 네이버에 바로 등록하거나 내려받아 직접 올리세요</b>
      <span style={{ fontSize: 12, color: 'var(--sub)' }}>직접 올릴 때: 네이버 광고 관리 → 해당 광고그룹 → 확장소재 → 추가.</span>
      <span style={{ fontSize: 12, color: 'var(--sub)' }}>이 기능의 출력: 정확히 640×640 PNG, 5MB 이하.</span>
      <ImageDraftCard groups={groups} />
      {ITEMS.map((x) => (
        <div key={x.title} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontWeight: 600 }}>{x.title} <a href={x.href} target="_blank" rel="noreferrer noopener" style={{ fontWeight: 400, fontSize: 12 }}>공식 기준</a></span>
          <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--sub)', fontSize: 12, display: 'flex', flexDirection: 'column', gap: 2 }}>
            {x.lines.map((l) => <li key={l}>{l}</li>)}
          </ul>
        </div>
      ))}
    </div>
  );
}
