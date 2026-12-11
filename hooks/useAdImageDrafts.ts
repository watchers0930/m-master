// hooks/useAdImageDrafts.ts — 네이버 이미지 확장소재 시안(설계서 docs/02-design/features/api.design.md §3.4).
// - 화면은 항상 slot 하나씩 순차 호출한다(네 장 일괄 요청 미사용 — 응답 크기 상한). 서버 저장 없음 → 시안은 이 훅의 메모리에만 있다.
// - 유료 호출이라 자동 재시도 없음. 확인창 통과 직후 busyRef를 동기적으로 잠가 연타·중복 과금을 막는다.
// - 미리보기는 object URL. 교체·언마운트 때 revoke한다. 언마운트되면 남은 장은 호출하지 않는다(떠난 화면에서 과금 금지).
// - 과금 불명 이력은 슬롯 상태와 따로 센다 — 그 장을 다시 만들어 상태가 바뀌어도 '누적 비용이 불완전하다'는 사실은 지워지지 않는다.
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AdsApiError, createAdImageDraft } from '@/lib/api/ads';
import { errorView, type ErrorView } from '@/lib/api/ads-format';
import { IMAGE_SLOTS, type ImageSlot } from '@/lib/ads/extensions/image-slots';
import { base64ToBytes, readPngDimensions } from '@/lib/image/png';
import type { AdImageDraftDTO } from '@/types/ads';

export type ReadyImage = { dto: AdImageDraftDTO; previewUrl: string };
export type SlotState =
  | { status: 'empty' }
  | { status: 'running'; previous?: ReadyImage }
  | { status: 'ready'; image: ReadyImage }
  | { status: 'failed'; error: ErrorView; costKrw: number; chargeUnknown: boolean; previous?: ReadyImage }
  | { status: 'skipped' };
export type DraftProgress = { done: number; total: number };

const CONFIRM_ALL = '이미지 시안 4장을 만듭니다. 예상 약 400원(장당 약 100원)이며 AI 검사 비용이 조금 더 들 수 있습니다. 계속할까요?';
const CONFIRM_ONE = '이 이미지를 다시 만듭니다. 약 100원과 AI 검사 비용이 들 수 있습니다. 계속할까요?';
const UNKNOWN_PREFIX = '앞서 과금 여부를 확인할 수 없는 건이 있습니다. 비용 원장을 먼저 확인하세요.\n\n';

/** 묶음을 멈추지 않는 실패(그 장만 실패) — 설계서 §3.4. 그 밖은 전부 남은 장을 skipped로. */
const CONTINUE_CODES = new Set(['ads_image_invalid', 'ads_image_too_large']);
/** 과금 여부를 아는 실패(외부 유료 호출 없음, 또는 기록액이 details.costKrw로 확정) — 설계서 §3.2 실패 표. 그 밖(네트워크·타임아웃·500 등)은 불명. */
const KNOWN_CHARGE_CODES = new Set([
  'bad_request', 'validation', 'unauthorized', 'forbidden_origin', 'not_found',
  'ads_cost_limit', 'ads_image_model_unsupported', 'ads_image_invalid', 'ads_image_too_large',
]);

const emptySlots = (): Record<ImageSlot, SlotState> =>
  Object.fromEntries(IMAGE_SLOTS.map((s) => [s, { status: 'empty' }])) as Record<ImageSlot, SlotState>;

const readyOf = (s: SlotState): ReadyImage | undefined =>
  s.status === 'ready' ? s.image : s.status === 'running' || s.status === 'failed' ? s.previous : undefined;

/** 서버가 준 비용 값 — 음수·NaN·비숫자는 0으로(화면 누적을 망가뜨리지 않는다). */
const safeKrw = (raw: unknown): number => (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : 0);

/** 미리보기 object URL. PNG가 아니면(시그니처·IHDR 불일치) 던진다 — 서버 검사와 같은 공용 판독기(lib/image/png). */
function toPreviewUrl(b64Png: string): string {
  const bytes = base64ToBytes(b64Png);
  if (!bytes || !readPngDimensions(bytes)) throw new Error('not_png');
  return URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/png' }));
}

type Outcome =
  | { ok: true; dto: AdImageDraftDTO; costKrw: number }
  | { ok: false; code: string; error: ErrorView; costKrw: number; chargeUnknown: boolean };

function failureOf(err: unknown): Extract<Outcome, { ok: false }> {
  const api = err instanceof AdsApiError ? err : null;
  const code = api?.code ?? 'unknown';
  const costKrw = safeKrw(api?.details.costKrw);
  const chargeUnknown = api?.details.chargeUnknown === true || api?.status === 0 || !KNOWN_CHARGE_CODES.has(code);
  return { ok: false, code, error: errorView(err), costKrw, chargeUnknown };
}

async function requestOne(slot: ImageSlot): Promise<Outcome> {
  try {
    const data = await createAdImageDraft({ slot });
    const costKrw = safeKrw(data?.costKrw);
    const dto = Array.isArray(data?.images) ? data.images.find((i) => i?.slot === slot && typeof i.b64Png === 'string') : undefined;
    if (dto) return { ok: true, dto, costKrw };
    // 단일 슬롯 200은 항상 images 1장(설계서 §3.2). 어긋나면 기록된 비용은 잃지 않고 실패로 보인다.
    const f = Array.isArray(data?.failed) ? data.failed.find((x) => x?.slot === slot) : undefined;
    return {
      ok: false, code: f?.code ?? 'ads_image_invalid', costKrw, chargeUnknown: f?.chargeUnknown === true,
      error: { message: f?.message ?? '이미지를 받지 못했습니다. 생성 비용은 기록되었을 수 있습니다.', urgent: false, reload: false },
    };
  } catch (err) {
    return failureOf(err);
  }
}

export function useAdImageDrafts() {
  const [slots, setSlots] = useState<Record<ImageSlot, SlotState>>(emptySlots);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<DraftProgress | null>(null);
  const [confirmedKrw, setConfirmedKrw] = useState(0);
  // 과금 불명 건수(슬롯별 누적). 이 화면에서는 원장을 확인할 수단이 없으므로 줄이지 않는다.
  const [unknownBySlot, setUnknownBySlot] = useState<Partial<Record<ImageSlot, number>>>({});
  const unknownRef = useRef(unknownBySlot);
  unknownRef.current = unknownBySlot;
  const busyRef = useRef(false);
  const mountedRef = useRef(false);
  const slotsRef = useRef(slots);
  const urlsRef = useRef(new Set<string>());
  slotsRef.current = slots;

  useEffect(() => {
    mountedRef.current = true;
    const urls = urlsRef.current;
    return () => {
      mountedRef.current = false;
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.clear();
    };
  }, []);

  const patch = useCallback((slot: ImageSlot, next: SlotState) => {
    setSlots((prev) => ({ ...prev, [slot]: next }));
  }, []);

  /** 한 장 실행. 반환값 = 묶음을 계속해도 되는가. */
  const runSlot = useCallback(async (slot: ImageSlot): Promise<boolean> => {
    const previous = readyOf(slotsRef.current[slot]);
    patch(slot, { status: 'running', previous });
    const out = await requestOne(slot);
    if (!mountedRef.current) return false; // 화면을 떠남 — URL을 만들지 않고 남은 장도 호출하지 않는다
    setConfirmedKrw((k) => k + out.costKrw);
    if (out.ok) {
      let previewUrl: string;
      try {
        previewUrl = toPreviewUrl(out.dto.b64Png);
      } catch {
        // 비용은 이미 기록됨(위에서 누적). 이전 이미지는 살려 두고, 원인 불명 클라이언트 오류라 묶음은 멈춘다(추가 과금 방지).
        const error = { message: '이미지를 받았지만 미리보기를 만들지 못했습니다. 생성 비용은 기록되었습니다.', urgent: false, reload: false };
        patch(slot, { status: 'failed', error, costKrw: out.costKrw, chargeUnknown: false, previous });
        return false;
      }
      urlsRef.current.add(previewUrl);
      if (previous) { URL.revokeObjectURL(previous.previewUrl); urlsRef.current.delete(previous.previewUrl); }
      patch(slot, { status: 'ready', image: { dto: out.dto, previewUrl } });
      return true;
    }
    if (out.chargeUnknown) setUnknownBySlot((m) => ({ ...m, [slot]: (m[slot] ?? 0) + 1 }));
    patch(slot, { status: 'failed', error: out.error, costKrw: out.costKrw, chargeUnknown: out.chargeUnknown, previous });
    return CONTINUE_CODES.has(out.code);
  }, [patch]);

  const lock = useCallback((message: string): boolean => {
    if (busyRef.current) return false;
    if (!confirm(message)) return false;
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    return true;
  }, []);
  const unlock = useCallback(() => {
    busyRef.current = false;
    if (!mountedRef.current) return;
    setBusy(false);
    setProgress(null);
  }, []);

  const createAll = useCallback(async () => {
    const anyUnknown = Object.values(unknownRef.current).some((n) => (n ?? 0) > 0);
    if (!lock(anyUnknown ? UNKNOWN_PREFIX + CONFIRM_ALL : CONFIRM_ALL)) return;
    try {
      for (let i = 0; i < IMAGE_SLOTS.length; i += 1) {
        setProgress({ done: i, total: IMAGE_SLOTS.length });
        const cont = await runSlot(IMAGE_SLOTS[i]);
        if (cont) continue;
        if (!mountedRef.current) return;
        // 남은 장은 실행하지 않는다. 이미 받아 둔 이미지·앞선 실패(과금 불명 포함)는 덮어쓰지 않는다 — 빈 칸만 skipped.
        for (const rest of IMAGE_SLOTS.slice(i + 1)) {
          const st = slotsRef.current[rest].status;
          if (st === 'empty' || st === 'skipped') patch(rest, { status: 'skipped' });
        }
        return;
      }
    } finally {
      unlock();
    }
  }, [lock, unlock, runSlot, patch]);

  const recreate = useCallback(async (slot: ImageSlot) => {
    if (!lock((unknownRef.current[slot] ?? 0) > 0 ? UNKNOWN_PREFIX + CONFIRM_ONE : CONFIRM_ONE)) return;
    try {
      setProgress({ done: 0, total: 1 });
      await runSlot(slot);
    } finally {
      unlock();
    }
  }, [lock, unlock, runSlot]);

  const unknownCharges = Object.values(unknownBySlot).reduce<number>((a, n) => a + (n ?? 0), 0);
  return { slots, busy, progress, confirmedKrw, unknownCharges, createAll, recreate };
}
