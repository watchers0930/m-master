// 비중 막대(한 색). 숫자는 항상 옆 글자로 함께 보여주므로 화면 읽기 프로그램에서는 숨긴다.
export function ShareBar({ ratio }: { ratio: number | null }) {
  const width = ratio === null ? 0 : Math.min(100, Math.max(0, ratio * 100));
  return (
    <div aria-hidden="true" style={{ height: 8, borderRadius: 4, background: 'var(--n100)', overflow: 'hidden' }}>
      <div style={{ width: `${width}%`, height: '100%', borderRadius: '0 4px 4px 0', background: 'var(--blue-400)' }} />
    </div>
  );
}
