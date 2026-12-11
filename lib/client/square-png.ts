// lib/client/square-png.ts — 이미지 시안 내려받기 변환(설계서 docs/02-design/features/api.design.md §3.4). 브라우저 전용.
// - 입력: 서버가 준 b64Png를 공용 판독기(lib/image/png)로 시그니처·1024 정사각 확인 → 아니면 변환하지 않는다.
// - 출력: canvas 640×640 → toBlob('image/png') → 바이트를 다시 읽어 정확히 640×640·image/png·5MB 이하인지 확인.
// - 자원: ImageBitmap.close()·canvas 버퍼 해제·object URL revoke를 finally에서 반드시 한다.
// - 오류 문구는 고정 두 가지만(브라우저 원문 오류는 화면에 싣지 않는다). 판정부(plan·check)는 순수 함수.
import { OUTPUT_MAX_BYTES, OUTPUT_SIZE_PX, SOURCE_SIZE_PX } from '@/lib/ads/extensions/image-slots';
import { base64ToBytes, readPngDimensions } from '@/lib/image/png';

const MSG_FAILED = '변환에 실패했습니다.';
const MSG_TOO_LARGE = '5MB를 넘어 내려받을 수 없습니다.';

/** 화면에 그대로 보여도 되는 변환 오류(고정 문구). */
export class SquarePngError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SquarePngError';
  }
}

const isPositiveInt = (n: number) => Number.isSafeInteger(n) && n > 0;

/** 원본이 정사각형인가(순수). 0·음수·비정수·NaN도 not_square. */
export function planSquareOutput(srcW: number, srcH: number): { ok: true } | { ok: false; reason: 'not_square' } {
  return isPositiveInt(srcW) && srcW === srcH ? { ok: true } : { ok: false, reason: 'not_square' };
}

/** 출력 Blob 판정(순수). 순서: 형식 → 용량 → 픽셀 크기. null = 통과. */
export function checkOutputBlob(type: string, size: number, w: number, h: number): null | 'mime' | 'too_large' | 'size_mismatch' {
  if (type !== 'image/png') return 'mime';
  if (!(size <= OUTPUT_MAX_BYTES)) return 'too_large';
  if (!isPositiveInt(size) || w !== OUTPUT_SIZE_PX || h !== OUTPUT_SIZE_PX) return 'size_mismatch';
  return null;
}

type BitmapLike = { width: number; height: number; close?: () => void };
type Ctx2D = Pick<CanvasRenderingContext2D, 'drawImage' | 'imageSmoothingEnabled' | 'imageSmoothingQuality'>;
type CanvasLike = { width: number; height: number; getContext(id: '2d'): Ctx2D | null; toBlob(cb: (b: Blob | null) => void, type: string): void };
export type CanvasDeps = {
  createBitmap?: (blob: Blob) => Promise<BitmapLike>;
  createCanvas?: (w: number, h: number) => CanvasLike;
};

function defaultCreateBitmap(blob: Blob): Promise<BitmapLike> {
  if (typeof createImageBitmap !== 'function') return Promise.reject(new SquarePngError(MSG_FAILED));
  return createImageBitmap(blob);
}

function defaultCreateCanvas(w: number, h: number): CanvasLike {
  if (typeof document === 'undefined') throw new SquarePngError(MSG_FAILED);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** b64Png(1024 정사각 PNG) → 정확히 640×640 PNG Blob. 실패는 SquarePngError(고정 문구)만 던진다. */
export async function toSquarePngBlob(b64Png: string, deps: CanvasDeps = {}): Promise<Blob> {
  const bytes = typeof b64Png === 'string' ? base64ToBytes(b64Png) : null;
  const dims = bytes ? readPngDimensions(bytes) : null;
  if (!bytes || !dims || !planSquareOutput(dims.width, dims.height).ok || dims.width !== SOURCE_SIZE_PX) throw new SquarePngError(MSG_FAILED);

  let bitmap: BitmapLike | null = null;
  let canvas: CanvasLike | null = null;
  try {
    bitmap = await (deps.createBitmap ?? defaultCreateBitmap)(new Blob([bytes as BlobPart], { type: 'image/png' }));
    // 디코더가 읽은 크기가 헤더와 다르면(손상·위장) 그리지 않는다.
    if (bitmap.width !== dims.width || bitmap.height !== dims.height) throw new SquarePngError(MSG_FAILED);
    canvas = (deps.createCanvas ?? defaultCreateCanvas)(OUTPUT_SIZE_PX, OUTPUT_SIZE_PX);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new SquarePngError(MSG_FAILED);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap as unknown as CanvasImageSource, 0, 0, OUTPUT_SIZE_PX, OUTPUT_SIZE_PX);
    const target = canvas;
    const blob = await new Promise<Blob | null>((resolve) => target.toBlob(resolve, 'image/png'));
    if (!blob) throw new SquarePngError(MSG_FAILED);
    // 용량 먼저 — 5MB를 넘는 Blob은 바이트를 읽지 않는다.
    if (blob.type === 'image/png' && !(blob.size <= OUTPUT_MAX_BYTES)) throw new SquarePngError(MSG_TOO_LARGE);
    const out = readPngDimensions(new Uint8Array(await blob.arrayBuffer()));
    const reason = checkOutputBlob(blob.type, blob.size, out?.width ?? 0, out?.height ?? 0);
    if (reason) throw new SquarePngError(reason === 'too_large' ? MSG_TOO_LARGE : MSG_FAILED);
    return blob;
  } catch (e) {
    throw e instanceof SquarePngError ? e : new SquarePngError(MSG_FAILED);
  } finally {
    bitmap?.close?.();
    if (canvas) { canvas.width = 0; canvas.height = 0; } // 브라우저 canvas 메모리 즉시 반환(Safari 총량 제한)
  }
}

export type DownloadDeps = { doc?: Document; urls?: Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'>; defer?: (fn: () => void) => void };

/** Blob을 파일로 내려받는다. a를 문서에 붙여 클릭(Firefox) → 제거, object URL은 클릭이 처리된 뒤 해제한다. */
export function downloadBlob(blob: Blob, fileName: string, deps: DownloadDeps = {}): void {
  const doc = deps.doc ?? (typeof document === 'undefined' ? undefined : document);
  if (!doc?.body) throw new SquarePngError(MSG_FAILED);
  const urls = deps.urls ?? URL;
  // 즉시 revoke하면 일부 브라우저(Safari 등)에서 다운로드가 취소될 수 있어 다음 틱 이후로 미룬다.
  const defer = deps.defer ?? ((fn: () => void) => { setTimeout(fn, 1000); });
  const url = urls.createObjectURL(blob);
  const a = doc.createElement('a');
  try {
    a.href = url;
    a.download = fileName;
    a.rel = 'noopener';
    a.style.display = 'none';
    doc.body.appendChild(a);
    a.click();
  } finally {
    a.remove();
    defer(() => urls.revokeObjectURL(url));
  }
}
