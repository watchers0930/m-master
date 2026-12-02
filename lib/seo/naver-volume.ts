// lib/seo/naver-volume.ts — SEO 진단의 네이버 검색량 작업 실행. 소유자가 연결한 네이버 검색광고 계정의 키워드 도구(무료)를 쓴다.
// - DataForSEO를 거치지 않는다: 과금이 없어 '제출했는지 모름(uncertain)' 상태를 만들지 않고, 실패는 단순 실패로 끝낸다.
//   실행 도중 프로세스가 끊겨 '진행 중'으로 남으면 recoverExpired(lib/seo/pending.ts)가 다시 대기로 돌린다(재조회해도 과금 없음).
// - 광고 계정이 없으면 실패가 아니라 건너뜀(안내 문구).
import type { SeoTask } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withAccountClient, type AdsDeps } from "@/lib/ads/account-core";
import { lookupKeywordStats } from "@/lib/ads/keywords";
import { NaverAdsError } from "@/lib/external/naver-searchad";
import { naverCheckpoint } from "./adapters/naver-volume";
import type { FrozenInput } from "./adapters/types";
import { beginExecution, markTask, taskResult } from "./tasks";

export const NAVER_NO_ACCOUNT = "네이버 검색광고 계정을 연결하면 네이버 검색량을 수집합니다.";
export const NAVER_KEY_INVALID = "네이버 검색광고 계정 키를 확인해 주세요.";
export const NAVER_LOOKUP_FAILED = "네이버 키워드 도구 조회에 실패했습니다.";
// 진단 이어가기 라우트 수명(60초) 안에서 저장(소유자 잠금 포함)까지 끝나도록 호출 몫을 작게 잡는다. 넘기면 실패 → 다음 진단에서 다시.
const CALL_BUDGET_MS = 20000;

export async function executeNaverVolume(task: SeoTask, input: FrozenInput, deps: AdsDeps = {}) {
  const account = await prisma.adAccount.findFirst({
    where: { ownerId: task.ownerId, status: "active" },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  if (!account) {
    // 키가 무효가 된 계정은 '연결 안 됨'이 아니다 — 조용한 건너뜀으로 숨기지 않고 실패로 알린다.
    const broken = await prisma.adAccount.count({ where: { ownerId: task.ownerId, status: "invalid_key" } });
    await markTask(task, broken ? "failed" : "skipped", broken ? NAVER_KEY_INVALID : NAVER_NO_ACCOUNT);
    return;
  }
  // 점유가 유효할 때만 진행한다(낡은 작업자는 여기서 멈춘다). 이 뒤로는 어떤 오류도 작업을 '진행 중'으로 남기지 않는다.
  await beginExecution(task);
  try {
    const deadline = Date.now() + CALL_BUDGET_MS;
    const targets = input.keywords ?? [];
    const stats = await withAccountClient(
      account,
      { ...deps, callBudget: deps.callBudget ?? (() => deadline - Date.now()) },
      (client) => lookupKeywordStats(client, targets),
    );
    await taskResult(task, naverCheckpoint(targets, stats));
  } catch (error) {
    const keyProblem = error instanceof NaverAdsError && ["ads_auth_failed", "ads_not_connected"].includes(error.reason);
    console.error("[seo/naver-volume] 실패:", error instanceof NaverAdsError ? error.reason : error instanceof Error ? error.name : "unknown");
    await markTask(task, "failed", keyProblem ? NAVER_KEY_INVALID : NAVER_LOOKUP_FAILED);
  }
}
