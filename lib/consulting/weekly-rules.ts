import type { PerformanceSummary } from '@/types/marketing-performance';
import type { WeeklyEvidence, WeeklyVerdict } from '@/types/consulting-weekly';
import { STEP_TEXT, COST_UNAVAILABLE, COST_BASIS, ADS_NO_DATA, cautionText, ga4Notes } from '@/lib/marketing-performance/text';
export function weeklyVerdict(s: PerformanceSummary): WeeklyVerdict {
  const g = s.ga4;
  if (g.state === 'error') return { state: 'held', reason: 'ga4_error', title: '판단 보류 — GA4 조회 실패', sentence: 'GA4 데이터를 조회하지 못했습니다.' };
  if (g.state !== 'ok') return { state: 'held', reason: 'ga4_not_connected', title: '판단 보류 — GA4 연결 필요', sentence: 'GA4 연결을 확인하세요.' };
  if (!g.data.current_complete) return { state: 'held', reason: 'ga4_incomplete', title: '판단 보류 — 이번 기간 데이터 불완전', sentence: '이번 기간의 집계가 완전하지 않습니다.' };
  const { sessions, form_start, sign_up } = g.data.current;
  if (!sessions && !form_start && !sign_up) return { state: 'bottleneck', code: 'inflow', title: '유입 부족 점검', sentence: '이번 기간에 세션과 가입 이벤트가 관측되지 않았습니다.' };
  if (s.steps.state !== 'ok') return { state: 'held', reason: 'not_sequential', title: '판단 보류 — 단계 수치가 맞지 않음', sentence: '세션과 이벤트 수치의 순서를 확인하세요.' };
  if (sign_up > form_start) return { state: 'held', reason: 'signup_exceeds_form_start', title: '판단 보류 — 가입 시작 계측 확인', sentence: '가입 이벤트가 가입 폼 시작보다 많습니다.' };
  return { state: 'bottleneck', code: s.steps.check_step, title: STEP_TEXT[s.steps.check_step] + ' 점검', sentence: '이벤트 수 차이가 가장 큰 구간입니다.' };
}
export function weeklyEvidence(s: PerformanceSummary): WeeklyEvidence[] {
  const g = s.ga4, ok = g.state === 'ok' && !!g.data.first_measured_on;
  const reason = g.state === 'error' ? 'GA4 조회 실패' : g.state !== 'ok' ? 'GA4 연결 필요' : '첫 측정일 확인 불가';
  const note = ok ? (g.state === 'ok' && !g.data.current_complete ? '집계가 완전하지 않음' : null) : reason;
  const current = g.state === 'ok' ? g.data.current : null;
  const previous = g.state === 'ok' && g.data.previous_complete ? g.data.previous.sign_up : null;
  const adsOk = s.ads.state === 'ok' && s.ads.data.coverage.complete;
  const adsNote = '연결된 광고 계정 전체 합계';
  const adsCostNote = s.ads.state === 'no_data' ? ADS_NO_DATA[s.ads.reason]
    : s.ads.state === 'error' ? '광고 조회 실패'
    : adsOk ? adsNote : adsNote + ' · 광고 성과 수집 불완전';
  return [
    { id:'ga4_sessions', label:'세션', source:'ga4', value:ok ? current!.sessions : null, unit:'건', period:s.period.current, note },
    { id:'ga4_form_start', label:'가입 폼 시작', source:'ga4', value:ok ? current!.form_start : null, unit:'건', period:s.period.current, note },
    { id:'ga4_sign_up', label:'가입', source:'ga4', value:ok ? current!.sign_up : null, unit:'건', period:s.period.current, note },
    { id:'ga4_sign_up_previous', label:'직전 기간 가입', source:'ga4', value:previous, unit:'건', period:s.period.previous, note:previous === null ? (g.state !== 'ok' ? reason : '직전 기간 집계 확인 불가') : null },
    { id:'ads_cost', label:'광고비(VAT 별도)', source:'ads', value:adsOk && s.ads.state === 'ok' ? s.ads.data.cost_krw : null, unit:'원', period:s.period.current, note:adsCostNote },
    { id:'ads_cost_per_signup', label:'전체 가입당 광고비', source:'ads', value:s.cost_per_signup.state === 'ok' ? s.cost_per_signup.krw : null, unit:'원', period:s.period.current, note:adsCostNote + (s.cost_per_signup.state === 'unavailable' ? ' · ' + COST_UNAVAILABLE[s.cost_per_signup.reason] : '') },
  ];
}
export function weeklyCautions(s: PerformanceSummary): string[] {
  const g = s.ga4, data = g.state === 'ok' ? g.data : null;
  const notes = s.verdict.cautions.map(c => cautionText(c, { measured: data?.first_measured_on ?? null, signUp: data?.sign_up_first_seen_on ?? null }));
  if (g.state === 'ok') notes.push(...ga4Notes(g.meta));
  notes.push('세션과 이벤트는 따로 센 수치입니다. 같은 사람의 이동 순서가 아닙니다');
  if ((s.ads.state === 'ok' && s.ads.data.coverage.complete) || s.cost_per_signup.state === 'ok') notes.push(COST_BASIS);
  return [...new Set(notes)];
}
