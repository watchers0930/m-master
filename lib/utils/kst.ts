// lib/utils/kst.ts — 한국 시간 표시 공용 함수(컨설팅·SEO 화면이 함께 쓴다).
const KST = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

/** ISO 시각 → 한국 시간 'YYYY-MM-DD HH:mm'. 없거나 해석할 수 없으면 '—' */
export function formatKst(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : KST.format(d);
}

/**
 * 관측·수집 '시각' → 한국 날짜. 기간의 양 끝(range·period)에는 쓰지 않는다 —
 * 그 값은 UTC 하루 경계(…T23:59:59.999Z)로 적은 달력 날짜라 변환하면 하루 밀린다(constants.formatDate).
 */
export function formatKstDate(iso: string | null | undefined): string {
  return formatKst(iso).slice(0, 10);
}
