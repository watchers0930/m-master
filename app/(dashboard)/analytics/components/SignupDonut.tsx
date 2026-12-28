// 두 기간 가입 비중 도넛(SVG). 목표 달성률이 아니다. 같은 값을 범례 글자로도 보여준다.
import type { SignupComparison } from '@/types/marketing-performance';
import { num, percent } from './performance-text';

const SIZE = 148;
const STROKE = 18;
const R = (SIZE - STROKE) / 2;
const LENGTH = 2 * Math.PI * R;
const GAP = 2; // 두 호 사이 간격(px)

const CURRENT = 'var(--blue-400)';
const PREVIOUS = 'var(--blue-300)';

function Arc({ from, share, color, label, gap }: { from: number; share: number; color: string; label: string; gap: number }) {
  if (share <= 0) return null;
  const length = Math.max(0, share * LENGTH - gap);
  return (
    <circle
      cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" stroke={color} strokeWidth={STROKE}
      strokeDasharray={`${length} ${LENGTH - length}`} strokeDashoffset={-(from * LENGTH + gap / 2)}
      transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
    >
      <title>{label}</title>
    </circle>
  );
}

function Legend({ color, label, value }: { color: string; label: string; value: number }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 2, background: color }} />
      {label} <strong style={{ color: 'var(--text)' }}>{num(value)}건</strong>
    </span>
  );
}

export function SignupDonut({ signups }: { signups: SignupComparison }) {
  const share = signups.current_share;
  const gap = share !== null && share > 0 && share < 1 ? GAP : 0;
  const currentLabel = `이번 기간 ${num(signups.current)}건`;
  const previousLabel = `전 기간 ${num(signups.previous)}건`;
  return (
    <figure style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, width: 220, maxWidth: '100%' }}>
      <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={`두 기간 가입 비중: ${currentLabel}, ${previousLabel}`}>
        <circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" stroke="var(--n100)" strokeWidth={share === null ? STROKE : 0} />
        {share !== null && (
          <>
            <Arc from={0} share={share} color={CURRENT} label={currentLabel} gap={gap} />
            <Arc from={share} share={1 - share} color={PREVIOUS} label={previousLabel} gap={gap} />
          </>
        )}
        <text x="50%" y="50%" textAnchor="middle" dominantBaseline="central" fontSize={share === null ? 15 : 22} fontWeight={700} fill="var(--text)">
          {share === null ? '0건 / 0건' : percent(share)}
        </text>
      </svg>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '2px 12px', fontSize: 12, color: 'var(--sub)' }}>
        <Legend color={CURRENT} label="이번 기간" value={signups.current} />
        <Legend color={PREVIOUS} label="전 기간" value={signups.previous} />
      </div>
      <figcaption style={{ fontSize: 12, color: 'var(--sub)', textAlign: 'center' }}>
        두 기간 가입 합계에서 차지하는 비중(목표 달성률 아님)
      </figcaption>
    </figure>
  );
}
