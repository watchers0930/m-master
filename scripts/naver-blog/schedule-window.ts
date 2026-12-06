// scripts/naver-blog/schedule-window.ts — 예약 실행이 너무 늦게 시작됐는지 판정 (12-06 대장 결정)
//
// self-hosted 러너(mac-local)가 잠들어 있으면 예약 작업이 줄에서 기다리다 깨어나는 즉시 게시한다(새벽·다음 날 게시).
// 예약 실행(GitHub event=schedule)은 그 cron 이 가리킨 요일·시각부터 WINDOW_HOURS 안에서만 게시한다.
// 허용 시간대는 워크플로가 넘겨준 cron 문자열(github.event.schedule)에서 읽는다 — 요일·시각을 코드에 두 번 적지 않는다.
// 수동 실행(workflow_dispatch)은 점검·임시 발행용이라 적용하지 않는다. 읽을 수 없는 cron 이면 게시하지 않는다(닫힌 쪽).
export const WINDOW_HOURS = 3;

export type WindowDecision = { ok: true } | { ok: false; reason: 'late_schedule' | 'schedule_unreadable' };

function parseList(field: string, max: number): number[] | '*' | null {
  if (field === '*') return '*';
  const values = field.split(',').map(v => (/^\d+$/.test(v) ? Number(v) : NaN));
  return values.every(v => Number.isInteger(v) && v >= 0 && v <= max) ? values : null;
}

/** cron(UTC) 의 시(단일 값)·요일 목록으로 now 가 [예약 시각, +WINDOW_HOURS) 안인지. 일·월 지정 cron 은 다루지 않는다. */
export function scheduleWindow(trigger: string | undefined, cron: string | undefined, now: Date): WindowDecision {
  if (trigger !== 'schedule') return { ok: true };
  const fields = (cron ?? '').trim().split(/\s+/);
  if (fields.length !== 5 || fields[2] !== '*' || fields[3] !== '*') return { ok: false, reason: 'schedule_unreadable' };
  const hours = parseList(fields[1], 23);
  const days = parseList(fields[4], 7);
  if (!Array.isArray(hours) || hours.length !== 1 || !days) return { ok: false, reason: 'schedule_unreadable' };
  // now 에서 0~WINDOW_HOURS-1 시간 전 중 하나가 '예약 요일의 예약 시'면 허용 — 자정을 넘는 시간대도 그대로 맞는다.
  for (let back = 0; back < WINDOW_HOURS; back++) {
    const t = new Date(now.getTime() - back * 3_600_000);
    const day = t.getUTCDay();
    if (t.getUTCHours() === hours[0] && (days === '*' || days.some(d => d % 7 === day))) return { ok: true };
  }
  return { ok: false, reason: 'late_schedule' };
}
