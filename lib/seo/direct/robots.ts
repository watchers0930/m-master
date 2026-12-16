// lib/seo/direct/robots.ts — robots.txt 응답을 대상 URL별 허용 판정으로 바꾼다(순수 함수, I/O 없음).
// 해석은 검증된 파서 robots-parser(3.1.2 고정, RFC 9309: 가장 긴 매칭 우선·같은 길이면 Allow 우선·* $ 패턴·같은 UA 그룹 병합·
// 구체 UA 그룹이 있으면 * 그룹을 쓰지 않음·/robots.txt 암묵 허용)에 맡기고, 여기서는 응답 상태별 처리(RFC 9309 §2.3.1)만 한다.
// - 404·410 및 그 밖의 4xx → 허용(파일 없음과 같다), 2xx → 파싱, 5xx·접근 불가·크기 초과 → 판정 불가(unknown).
import robotsParser from "robots-parser";
import type { DirectReason } from "@/types/seo";

/** robots 그룹 매칭 토큰(진단 UA 의 제품 토큰과 같다). 이 그룹이 없으면 파서가 * 그룹을 쓴다. */
export const ROBOTS_TOKEN = "minteq-seo-check";
export const SEO_DIRECT_UA = "MINTEQ-SEO-Check/1.0 (+https://m-master.vercel.app)";

export interface RobotsFetch {
  httpStatus: number | null;
  /** 요청 자체가 실패한 사유(차단·다른 호스트·시간초과 등). */
  reason: DirectReason | null;
  body: string | null;
  truncated: boolean;
}
export interface RobotsVerdict { url: string; allowed: boolean | null; line: number | null }
export interface RobotsDecision {
  httpStatus: number | null;
  reason: DirectReason | null;
  /** 파일 없음(4xx)이면 "absent", 파싱했으면 "parsed". */
  basis: "absent" | "parsed" | null;
  verdicts: RobotsVerdict[];
}

/** robotsUrl 은 대상과 같은 scheme·host·port 의 /robots.txt 여야 한다(파서가 다른 출처 URL 은 판정하지 않는다). */
export function robotsDecision(fetched: RobotsFetch, robotsUrl: string, targets: string[]): RobotsDecision {
  const none = (reason: DirectReason): RobotsDecision =>
    ({ httpStatus: fetched.httpStatus, reason, basis: null, verdicts: targets.map((url) => ({ url, allowed: null, line: null })) });
  if (fetched.reason) return none(fetched.reason);
  const status = fetched.httpStatus;
  if (status === null) return none("read_failed");
  if (status >= 500) return none("http_5xx");
  if (status >= 400) return { httpStatus: status, reason: null, basis: "absent", verdicts: targets.map((url) => ({ url, allowed: true, line: null })) };
  if (status < 200 || status >= 300 || fetched.body === null) return none("unparseable");
  if (fetched.truncated) return none("too_large");
  const parser = robotsParser(robotsUrl, fetched.body);
  return {
    httpStatus: status, reason: null, basis: "parsed",
    verdicts: targets.map((url) => {
      const allowed = parser.isAllowed(url, ROBOTS_TOKEN);
      const line = parser.getMatchingLineNumber(url, ROBOTS_TOKEN);
      return { url, allowed: typeof allowed === "boolean" ? allowed : null, line: typeof line === "number" && line > 0 ? line : null };
    }),
  };
}

/** 대상 URL 의 robots.txt 주소(같은 scheme·host·port). */
export function robotsUrlOf(target: string): string | null {
  try { const u = new URL(target); return `${u.protocol}//${u.host}/robots.txt`; } catch { return null; }
}
