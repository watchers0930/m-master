// app/(dashboard)/visibility/chart-scale.ts
// 추세 그래프 세로축(순수). 낮은 비율이 바닥에 붙어 보이지 않게 최댓값에 맞춰 줄인다(설계 규칙 §5.3).

const STEPS = [0.1, 0.2, 0.4, 0.6, 0.8, 1];

/** 두 지표의 모든 값을 덮는 가장 작은 단계. 값이 없거나 모두 0이면 10%. */
export function axisMax(values: (number | null)[]): number {
  const top = values.reduce<number>((max, v) => (v !== null && v > max ? v : max), 0);
  return STEPS.find((step) => top <= step) ?? 1;
}

/** 눈금은 0·절반·최대 3개 */
export function axisTicks(max: number): number[] {
  return [0, max / 2, max];
}
