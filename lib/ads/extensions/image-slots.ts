export const IMAGE_SLOTS = ['sub1', 'sub2', 'sub3', 'main'] as const;
export type ImageSlot = (typeof IMAGE_SLOTS)[number];
export type ImageSlotMeta = { slot: ImageSlot; kind: 'sublink' | 'powerlink'; label: string; linkName: string | null; fileName: string };
export const IMAGE_SLOT_META: Readonly<Record<ImageSlot, ImageSlotMeta>> = {
  sub1: { slot: 'sub1', kind: 'sublink', label: '권리분석', linkName: '권리분석', fileName: 'vestra-sublink-1-권리분석.png' },
  sub2: { slot: 'sub2', kind: 'sublink', label: '전세 위험 진단', linkName: '전세위험진단', fileName: 'vestra-sublink-2-전세위험진단.png' },
  sub3: { slot: 'sub3', kind: 'sublink', label: '등기 감시', linkName: '등기감시', fileName: 'vestra-sublink-3-등기감시.png' },
  main: { slot: 'main', kind: 'powerlink', label: '베스트라 대표', linkName: null, fileName: 'vestra-main-베스트라.png' },
};
export const OUTPUT_SIZE_PX = 640;
export const OUTPUT_MAX_BYTES = 5_000_000;
export const SOURCE_SIZE_PX = 1024;
export const ESTIMATE_KRW_PER_IMAGE = 100;
