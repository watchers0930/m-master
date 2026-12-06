// scripts/naver-blog/flow.ts — claim 1건 처리 규칙 (Playwright와 분리된 순수 흐름, 단위 테스트 대상)
//
//   verify(사전) → [게시 단계: 발행 버튼 직전 verify] → complete | fail
//
// 원칙
//  - verify가 거절(409 등)되면 절대 게시하지 않는다(검토 철회·내용 변경·lease 만료).
//  - 최종 "발행" 클릭 전 실패 → fail(not_posted)  : claim 반납, 다음 주기 재대상
//  - 최종 "발행" 클릭 후 실패 → fail(unknown)     : 자동 재게시 금지, 수동 대조
//  - 게시 성공 → complete(재시도, 서버 멱등). 기록 실패 시 URL을 로그로 남겨 수동 대조.
//  - 서버에는 사유 코드만 보낸다(쿠키·비밀번호·HTML 원문 금지).
import { WorkerApiError, withRetry, type WorkerApi, type PendingItem, type FailOutcome, type FailReason } from './api-client';
import type { PublishHooks, PublishOutcome, PublishProgress } from './publish';
import { PublishCancelled } from './publish';
import { AccountMismatch } from './account';

export class VerifyRejected extends Error {
  constructor(readonly code: string) { super(`verify 거절: ${code}`); this.name = 'VerifyRejected'; }
}

export type ItemResult =
  | { status: 'published'; url: string }
  | { status: 'dry_run' }
  | { status: 'not_posted'; reason: FailReason }
  | { status: 'unknown'; reason: FailReason; url?: string };

export interface FlowDeps {
  api: WorkerApi;
  dryRun: boolean;
  deadlineMs: number;
  publish: (item: PendingItem, hooks: PublishHooks, progress: PublishProgress) => Promise<PublishOutcome>;
  retryDelayMs?: number;
  /** 예약 실행 마감(schedule-window.ts). 시간 상한(deadlineMs)과 합쳐 짧은 쪽으로 중단한다. 수동 실행은 null. */
  notAfter?: () => Date | null;
}

/** 서버 보고는 최선 노력. 보고 실패가 원래 결과를 덮어쓰지 않는다(lease 만료 시 서버가 unknown 처리). */
export async function reportFail(api: WorkerApi, item: PendingItem, outcome: FailOutcome, reason: FailReason, retryDelayMs = 2000) {
  try {
    await withRetry(() => api.fail(item, outcome, reason), 3, retryDelayMs);
    console.log(`[보고] fail(${outcome}, ${reason}) 전송`);
  } catch (error) {
    console.error(`[보고] fail 전송 실패: ${error instanceof WorkerApiError ? `${error.status} ${error.code}` : 'unknown'}`);
  }
}

async function verifyOrThrow(api: WorkerApi, item: PendingItem, retryDelayMs: number) {
  try { await withRetry(() => api.verify(item), 3, retryDelayMs); }
  catch (error) { throw new VerifyRejected(error instanceof WorkerApiError ? error.code : 'unknown_error'); }
}

/**
 * claim 1건 실행 단위. progress는 흐름이 만들고 소유하는 단 하나의 객체다 —
 * 게시 함수(publishOne)·시간초과 판정·종료 신호 처리(abort)가 모두 이 객체를 공유해야
 * "클릭 후 시간초과 → unknown"과 "중단 후 늦은 클릭 차단"이 실제로 성립한다.
 */
export interface ClaimRun {
  item: PendingItem;
  progress: PublishProgress;
  run: () => Promise<ItemResult>;
}

export function createClaimRun(item: PendingItem, deps: FlowDeps): ClaimRun {
  const progress: PublishProgress = { publishClicked: false };
  return { item, progress, run: () => executeClaim(item, deps, progress) };
}

export async function runClaimedItem(item: PendingItem, deps: FlowDeps): Promise<ItemResult> {
  return createClaimRun(item, deps).run();
}

async function executeClaim(item: PendingItem, deps: FlowDeps, progress: PublishProgress): Promise<ItemResult> {
  const delay = deps.retryDelayMs ?? 2000;
  const notPosted = async (reason: FailReason): Promise<ItemResult> => {
    await reportFail(deps.api, item, 'not_posted', reason, delay);
    return { status: 'not_posted', reason };
  };
  const unknown = async (reason: FailReason, url?: string): Promise<ItemResult> => {
    await reportFail(deps.api, item, 'unknown', reason, delay);
    return { status: 'unknown', reason, url };
  };

  // 1) 사전 verify — 본문 타이핑(수 분)에 들어가기 전 빠르게 거절 확인
  try { await verifyOrThrow(deps.api, item, delay); }
  catch (error) {
    console.error(`[verify] 사전 확인 거절(${(error as VerifyRejected).code}) — 게시하지 않음`);
    return notPosted('not_publishable');
  }

  // 2) 게시 — 발행 버튼 직전에 다시 verify, 전체 시간 상한
  const hooks: PublishHooks = {
    beforePublish: async () => {
      if (progress.cancelled) throw new VerifyRejected('cancelled');
      await verifyOrThrow(deps.api, item, delay);
      console.log('[verify] 게시 직전 확인 통과');
    },
  };
  // 예약 마감(schedule-window.ts)은 별도 검사 지점이 아니라 이 시간 상한 하나에 합친다 — 검사 지점을 늘려도 최종 클릭과의 틈이
  // 남았다(codex 12·13차 HIGH). 상한이 울리면 progress.cancelled 가 켜지고, 최종 클릭 직전 같은 동기 구간에서 막힌다(publish.ts).
  // 한계: 마감 전에 시작된 최종 클릭은 끝까지 간다(Playwright 동작 상한) — 기존 시간 상한과 같은 의미.
  const notAfter = deps.notAfter?.() ?? null;
  const startedAt = Date.now(); // 기준 시각은 한 번만 읽는다 — 두 번 읽으면 그 사이만큼 마감이 밀린다(codex 15차 MED)
  const untilNotAfter = notAfter ? notAfter.getTime() - startedAt : Infinity;
  if (untilNotAfter <= 0) {
    console.error('[예약] 마감 지남 — 게시하지 않음');
    return notPosted('late_schedule');
  }
  const limitMs = Math.min(deps.deadlineMs, untilNotAfter);
  const limitReason: FailReason = untilNotAfter < deps.deadlineMs ? 'late_schedule' : 'timeout';
  let timer: ReturnType<typeof setTimeout> | undefined;
  progress.deadlineAt = startedAt + limitMs; // 타이머가 늦게 돌아도 최종 클릭 직전에 시각으로 막는다(publish.ts assertNotCancelled)
  const deadline = new Promise<'timeout'>(resolve => { timer = setTimeout(() => resolve('timeout'), limitMs); });
  const outcome = await Promise.race([deps.publish(item, hooks, progress), deadline]);
  clearTimeout(timer);

  if (outcome === 'timeout') {
    // 동기적으로 중단 선언 → 이후 최종 클릭은 PublishCancelled로 막힌다.
    progress.cancelled = true;
    console.error(limitReason === 'late_schedule' ? '[예약] 게시 중 마감 도달 — 중단' : `[시간초과] ${Math.round(deps.deadlineMs / 1000)}초 초과`);
    return progress.publishClicked ? unknown(limitReason) : notPosted(limitReason);
  }

  if (!outcome.success) {
    // 상한 시각이 지나 최종 클릭 직전에 멈췄다(타이머보다 먼저 도착한 경우) — 시간 상한과 같은 사유로 보고
    if (outcome.cause instanceof PublishCancelled && !outcome.publishClicked) {
      progress.cancelled = true;
      return notPosted(limitReason);
    }
    if (outcome.cause instanceof VerifyRejected) {
      console.error(`[verify] 게시 직전 거절(${outcome.cause.code}) — 게시하지 않음`);
      return notPosted('not_publishable');
    }
    // 다른 블로그에 게시됐다 — 완료로 기록하지 않고 사람이 대조하게 한다(account.ts)
    if (outcome.cause instanceof AccountMismatch) return unknown('account_mismatch');
    if (outcome.publishClicked) return unknown(outcome.cause ? 'publish_error' : 'publish_url_missing');
    return notPosted('editor_error');
  }

  // 3) dry-run — 게시하지 않았으므로 claim 반납
  if (deps.dryRun) {
    await reportFail(deps.api, item, 'not_posted', 'dry_run', delay);
    return { status: 'dry_run' };
  }

  // 4) complete — 같은 토큰 재호출은 서버에서 멱등
  try {
    await withRetry(() => deps.api.complete(item, outcome.url), 4, delay);
    return { status: 'published', url: outcome.url };
  } catch (error) {
    const code = error instanceof WorkerApiError ? `${error.status} ${error.code}` : 'unknown';
    console.error(`[complete] 기록 실패(${code}) — 실제 게시됨, 수동 대조 필요: ${outcome.url}`);
    return unknown(error instanceof WorkerApiError && error.status === 400 ? 'publish_url_missing' : 'publish_error', outcome.url);
  }
}
