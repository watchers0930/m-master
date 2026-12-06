// app/(dashboard)/seo-audit/components/ReauditSetting.tsx
// 6-5 정기 SEO 재진단(기본 꺼짐): 주기를 고르면 그 주기마다 직전 전체·키워드 진단과 같은 설정으로 다시 진단한다.
// 비용이 드는 기능이라 켜기 전에 1회 비용과 상한을 보여 준다. 상한 = 설정 월 예산 + 플랜 월 진단 수(서버가 막는다).
'use client';

import { useSeoReaudit } from '../hooks/use-seo-reaudit';
import type { ReauditDays } from '../api';

const OPTIONS: { value: ReauditDays; label: string }[] = [
  { value: null, label: '끔' },
  { value: 7, label: '매주' },
  { value: 14, label: '2주마다' },
  { value: 30, label: '매달' },
];

export function ReauditSetting() {
  const { query, save } = useSeoReaudit();
  const current = query.data?.days ?? null;
  const pick = (v: ReauditDays) => {
    if (v === current || save.isPending) return;
    if (v !== null && !confirm('정기 재진단을 켭니다. 1회 약 500~600원(12월 실측)이 들고, 설정의 월 예산을 넘으면 멈춥니다. 계속할까요?')) return;
    save.mutate(v);
  };
  return (
    <div className="card" style={{ display: 'grid', gap: 10, padding: '16px 20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 13.5 }}>정기 재진단</strong>
        <div role="radiogroup" aria-label="정기 재진단 주기" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {OPTIONS.map((o) => (
            <button key={String(o.value)} type="button" role="radio" aria-checked={current === o.value}
              className={current === o.value ? 'btn btn-teal' : 'btn btn-ghost'} disabled={query.isPending || save.isPending} onClick={() => pick(o.value)}>
              {o.label}
            </button>
          ))}
        </div>
      </div>
      <p style={{ fontSize: 12, color: 'var(--sub)', margin: 0, lineHeight: 1.5 }}>
        직전 전체·키워드 진단과 같은 설정으로 자동으로 다시 진단해 순위·검색량 변화를 쌓습니다. 한 번도 진단하지 않은 도메인은 먼저 직접 진단하세요.
      </p>
      {(query.isError || save.isError) && <p role="alert" style={{ fontSize: 12, color: '#dc2626', margin: 0 }}>{((save.error ?? query.error) as Error)?.message}</p>}
    </div>
  );
}
