// scripts/naver-blog/schedule-window.ts — 예약 실행이 너무 늦게 시작됐는지 판정 (12-06 대장 결정)
//
// self-hosted 러너(mac-local)가 잠들어 있으면 예약 작업이 줄에서 기다리다 깨어나는 즉시 게시한다(새벽·다음 날 게시).
// 예약 실행(GitHub event=schedule)은 그 실행이 '만들어진 시각'(GitHub API run.created_at)부터 WINDOW_HOURS 안에서만 게시한다.
// cron 문자열로 시간대를 추정하지 않는다 — 분 단위 cron·다른 날 다시 돌린 실행을 구별하지 못했다(codex 12차 MED-2·3).
// 같은 마감을 발행 버튼 직전에도 다시 본다(flow.ts beforePublish — 시작 때 한 번만 보면 경계를 넘어 게시, codex 12차 HIGH).
// 수동 실행(workflow_dispatch)은 점검·임시 발행용이라 적용하지 않는다. 생성 시각을 읽지 못한 예약 실행은 게시하지 않는다(닫힌 쪽).
export const WINDOW_HOURS = 3;

export type WindowDecision =
  | { ok: true; notAfter: Date | null }
  | { ok: false; reason: 'late_schedule' | 'schedule_unreadable' };

export function scheduleWindow(trigger: string | undefined, runCreatedAt: string | null | undefined, now: Date): WindowDecision {
  if (trigger !== 'schedule') return { ok: true, notAfter: null };
  const created = Date.parse(runCreatedAt ?? '');
  if (!Number.isFinite(created)) return { ok: false, reason: 'schedule_unreadable' };
  const notAfter = created + WINDOW_HOURS * 3_600_000;
  return now.getTime() < notAfter ? { ok: true, notAfter: new Date(notAfter) } : { ok: false, reason: 'late_schedule' };
}

type FetchLike = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/** 이 실행의 생성 시각. 러너가 주는 GITHUB_* 값과 워크플로가 넘긴 GITHUB_TOKEN(actions: read)으로 읽는다. 실패하면 null. */
export async function fetchRunCreatedAt(env: Record<string, string | undefined>, fetchImpl: FetchLike = fetch as unknown as FetchLike): Promise<string | null> {
  const { GITHUB_API_URL = 'https://api.github.com', GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_TOKEN } = env;
  if (!GITHUB_REPOSITORY || !/^\d+$/.test(GITHUB_RUN_ID ?? '') || !GITHUB_TOKEN) return null;
  try {
    const res = await fetchImpl(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`, {
      headers: { authorization: `Bearer ${GITHUB_TOKEN}`, accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    const body = await res.json() as { created_at?: unknown };
    return typeof body.created_at === 'string' ? body.created_at : null;
  } catch {
    return null;
  }
}
