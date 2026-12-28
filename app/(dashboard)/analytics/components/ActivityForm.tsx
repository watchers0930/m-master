'use client';

// 외부 활동 등록(접힌 상태가 기본). 브라우저 검증은 빠른 안내용이고 최종 검증은 서버가 한다.
import { useState, type FormEvent } from 'react';
import { PerformanceApiError, type ActivityInput } from '@/hooks/marketingPerformanceApi';
import { useCreateActivity } from '@/hooks/useMarketingActivities';
import type { ActivitiesData, ActivityKind, PerformanceDays } from '@/types/marketing-performance';
import { activityRange, KIND_TEXT, kstToday } from './performance-text';

const KINDS: ActivityKind[] = ['blog', 'press', 'ad', 'other'];
const MIN_DATE = '2020-01-01';
const field = { width: '100%', height: 34, padding: '0 10px', fontSize: 12, fontFamily: 'inherit', color: 'var(--text)', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 6 } as const;
const label = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--sub)', minWidth: 0 } as const;

function errorText(error: Error): string {
  return error instanceof PerformanceApiError && error.code === 'conflict' ? '이미 등록된 활동입니다' : error.message;
}

/** listed: 지금 화면의 활동 목록. 로딩 중이거나 실패했으면 undefined — 그래도 기간 밖 안내는 days로 계산해 보여준다 */
export function ActivityForm({ days, listed }: { days: PerformanceDays; listed: ActivitiesData | undefined }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<ActivityInput>(() => ({ title: '', url: '', kind: 'blog', activity_date: kstToday() }));
  const [urlError, setUrlError] = useState<string | null>(null);
  const create = useCreateActivity();

  const change = (patch: Partial<ActivityInput>) => {
    setForm((f) => ({ ...f, ...patch }));
    setUrlError(null);
    if (!create.isPending) create.reset(); // 지난 결과 문구를 지운다
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (create.isPending) return;
    const input = { ...form, title: form.title.trim(), url: form.url.trim() };
    if (!/^https?:\/\//i.test(input.url)) { setUrlError('주소는 http:// 또는 https://로 시작해야 합니다'); return; }
    // 성공했을 때만 비운다 — 실패하면 입력값을 그대로 둔다
    create.mutate(input, { onSuccess: () => setForm((f) => ({ ...f, title: '', url: '' })) });
  };

  const saved = create.data;
  const savedText = () => {
    if (!saved) return null;
    const range = listed?.range ?? activityRange(days);
    if (saved.date < range.from || saved.date > range.to) return '등록했습니다. 선택한 기간 밖이라 목록에는 보이지 않습니다';
    if (listed?.truncated && !listed.items.some((i) => i.id === saved.id)) return '등록했습니다. 활동이 많아 목록에는 보이지 않을 수 있습니다';
    return '등록했습니다';
  };
  const error = urlError ?? (create.error ? errorText(create.error) : null);

  return (
    <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
      <button type="button" className="btn btn-teal" aria-expanded={open} aria-controls="activity-form" onClick={() => setOpen((o) => !o)}>
        {open ? '등록 닫기' : '외부 활동 등록'}
      </button>
      {/* 열었을 때만 그린다 — 미리 렌더된 HTML에 빌드 날의 '오늘'이 박히지 않게. 입력값은 위 상태에 남는다 */}
      {open && <form id="activity-form" onSubmit={submit} style={{ marginTop: 12 }}>
        <fieldset disabled={create.isPending} style={{ border: 'none', minWidth: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 10 }}>
          <label style={label}>제목
            <input style={field} required maxLength={200} value={form.title} onChange={(e) => change({ title: e.target.value })} />
          </label>
          <label style={label}>주소
            <input style={field} type="url" required maxLength={2000} placeholder="https://" value={form.url} onChange={(e) => change({ url: e.target.value })} />
          </label>
          <label style={label}>종류
            <select style={field} value={form.kind} onChange={(e) => change({ kind: e.target.value as ActivityKind })}>
              {KINDS.map((k) => <option key={k} value={k}>{KIND_TEXT[k]}</option>)}
            </select>
          </label>
          <label style={label}>활동 날짜
            <input style={field} type="date" required min={MIN_DATE} max={kstToday()} value={form.activity_date} onChange={(e) => change({ activity_date: e.target.value })} />
          </label>
        </fieldset>
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 10, fontSize: 12 }}>
          <button type="submit" className="btn btn-primary" disabled={create.isPending}>{create.isPending ? '등록 중…' : '활동 등록'}</button>
          {error && <span role="alert" style={{ color: '#b91c1c' }}>{error}</span>}
          {saved && !error && (
            <span role="status" style={{ color: 'var(--green-700)' }}>
              {savedText()}
            </span>
          )}
        </div>
      </form>}
    </div>
  );
}
