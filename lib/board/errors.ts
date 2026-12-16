// lib/board/errors.ts — 보드 오류(설계 §3 공통 오류 + 409 세부 코드). details는 jsonError가 error 객체에 펼친다(화면 BoardApiError가 읽음).
import { VisibilityError } from "@/lib/visibility/errors";

export class BoardError extends VisibilityError {
  constructor(code: string, message: string, status: number, public details?: Record<string, unknown>) {
    super(code, message, status);
  }
}

export const boardNotFound = () => new BoardError("not_found", "대상을 찾을 수 없습니다.", 404);
export const actionUnavailable = (reason: string) => new BoardError("action_unavailable", `지금은 실행할 수 없습니다: ${reason}`, 409, { reason });
