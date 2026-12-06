import { createEngine } from "./factory";
// 구글 AI 모드(6-3). 표준 대기열 SERP 1건 $0.0012(12-06 공식 가격표), 결과는 task_get/advanced.
export const googleAiMode = createEngine(
  "google_ai_mode",
  "serp/google/ai_mode/task_post",
  "serp_ai_mode",
);
