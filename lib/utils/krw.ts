// lib/utils/krw.ts — 원화 금액 표시의 단일 출처: 원 단위 반올림 + 천 단위 쉼표.
// AI 비용 칸(costKrw·krw 등)은 Float라 그대로 찍으면 '3,868.734 원'이 된다(12-21 대장 결정: 반올림).
// 표시 전용 — 저장값·합계·한도 판정은 원래 값 그대로 쓴다.

/** 3868.734 → '3,869' (단위 없이 — '원'을 따로 꾸미는 화면용). -0.4처럼 0으로 반올림되면 '-0' 대신 '0'. */
export function krwAmount(n: number): string {
  return (Math.round(n) || 0).toLocaleString('ko-KR');
}

/** 3868.734 → '3,869원' */
export function formatKrw(n: number): string {
  return `${krwAmount(n)}원`;
}
