// hooks/useConversionTracking.ts
// 광고 계정 전환 추적(4.5단계): 공통키·전환 유형 저장, 설치 확인 실행. 변경 후 계정 목록·개요를 다시 읽는다(낙관 갱신 없음).
'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { checkAdTracking, saveAdTracking } from '@/lib/api/ads';
import { invalidateAds } from '@/hooks/adsQueryKeys';

export function useConversionTracking(accountId: string) {
  const qc = useQueryClient();
  const refresh = () => invalidateAds(qc);
  const save = useMutation({
    mutationFn: (body: { wcsKey: string | null; conversionTypes: string[] }) => saveAdTracking(accountId, body),
    onSettled: refresh,
  });
  const check = useMutation({ mutationFn: () => checkAdTracking(accountId), onSettled: refresh });
  return { save, check };
}
