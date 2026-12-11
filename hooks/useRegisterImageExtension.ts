// hooks/useRegisterImageExtension.ts — 이미지 확장소재 네이버 등록(12-11). 시안(1024 PNG)을 canvas로 640 PNG로 바꿔 base64로 보낸다.
// 등록 = 네이버 쓰기 1회 → 자동 재시도 없음. 끝나면 그 그룹의 확장소재 현황을 다시 읽는다.
'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { registerGroupImageExtension } from '@/lib/api/ads';
import { adsQueryKeys } from '@/hooks/adsQueryKeys';
import { toSquarePngBlob } from '@/lib/client/square-png';

async function toBase64Png640(b64Png: string): Promise<string> {
  const blob = await toSquarePngBlob(b64Png);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// Vercel 요청 본문 상한(약 4.5MB) 아래로 — 넘치면 서버가 JSON이 아닌 413을 돌려 원인을 알 수 없다(적대 검토 M2, 12-11).
export const MAX_REGISTER_B64_CHARS = 4_000_000;
const tooLarge = () => Object.assign(new Error('이미지 용량이 커서 한 번에 보낼 수 없습니다(합계 약 3MB 이하 필요). 더 단순한 시안으로 다시 만들어 주세요.'), { code: 'image_payload_too_large' });

export type ImageRegisterRequest =
  | { groupId: string; type: 'POWER_LINK_IMAGE'; source: string }
  | { groupId: string; type: 'IMAGE_SUB_LINKS'; items: { name: string; final: string; source: string }[] };

export function useRegisterImageExtension() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (req: ImageRegisterRequest) => {
      if (req.type === 'POWER_LINK_IMAGE') {
        const image = await toBase64Png640(req.source);
        if (image.length > MAX_REGISTER_B64_CHARS) throw tooLarge();
        return registerGroupImageExtension(req.groupId, { type: req.type, image });
      }
      const items = [];
      for (const it of req.items) items.push({ name: it.name, final: it.final, image: await toBase64Png640(it.source) });
      if (items.reduce((n, x) => n + x.image.length, 0) > MAX_REGISTER_B64_CHARS) throw tooLarge();
      return registerGroupImageExtension(req.groupId, { type: req.type, items });
    },
    onSettled: (_d, _e, req) => qc.invalidateQueries({ queryKey: adsQueryKeys.extensions(req.groupId) }),
  });
}
