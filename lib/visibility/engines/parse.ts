import { z } from "zod";
import type { Citation, EngineId, EngineResult } from "./types";
import type { VendorEnvelope } from "@/lib/external/dataforseo";
import { citationHost } from "../normalize";
import { sanitizeVendorResponse } from "@/lib/external/vendor-response";
const node = z
  .object({
    type: z.string().optional(),
    text: z.string().nullable().optional(),
    markdown: z.string().nullable().optional(),
  })
  .passthrough();
type Node = z.infer<typeof node>;
function nodes(value: unknown): Node[] {
  return value == null ? [] : z.array(node).parse(value);
}
export function normalizeVendor(
  engine: EngineId,
  source: string,
  response: VendorEnvelope,
): EngineResult {
  const text: string[] = [],
    citations: Citation[] = [];
  const citationUrls = new Set<string>();
  const add = (value: unknown) => {
    for (const ref of nodes(value)) {
      const web =
        ref.web && typeof ref.web === "object"
          ? (ref.web as Record<string, unknown>)
          : ref;
      const url =
        typeof web.url === "string"
          ? web.url
          : typeof web.uri === "string"
            ? web.uri
            : undefined;
      if (url && citationHost(url) && !citationUrls.has(url)) {
        citationUrls.add(url);
        citations.push({
          url,
          ...(typeof web.title === "string" ? { title: web.title } : {}),
          position: citations.length + 1,
        });
      }
    }
  };
  const serpAio = engine === "ai_overviews" || engine === "google_ai_mode";
  /**
   * 링크 문법을 걷어 낸다 — 주소는 모두 인용으로. 각주형([[1]], [1])은 글자째 빼고, 일반 링크([브랜드](주소))는 글자를 남긴다
   * (본문에서 링크로 쓴 브랜드 추천이 언급에서 빠지던 회귀, codex 5차 MED). 출처명 오탐의 실제 원인은 상위 요약의 평문이라 그쪽을 쓰지 않는 것으로 막는다.
   */
  const stripLinks = (s: string) => s
    .replace(/\[{1,2}([^\]]*)\]{1,2}\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/g, (_m, label: string, url: string) => {
      add([{ url }]);
      return /^\[?\s*\d+\s*\]?$/.test(label) ? "" : label;
    })
    .replace(/\s+/g, " ").trim();
  /** text 가 있으면 그것을, 없으면 markdown 을 — 둘 다 링크 문법은 걷어 낸다. */
  const aioText = (node: Node): string => {
    if (typeof node.text === "string" && node.text.trim()) return stripLinks(node.text);
    return typeof node.markdown === "string" ? stripLinks(node.markdown) : "";
  };
  /** 자식·손자까지 내려가며 본문과 인용을 모은다(중첩된 문단을 놓치지 않게, codex 4차 MED). */
  const collectAio = (children: Node[], depth = 0) => {
    for (const child of children) {
      const t = aioText(child);
      if (t) text.push(t);
      add(child.sources);
      add(child.references);
      if (depth < 4) collectAio(nodes(child.items), depth + 1);
    }
  };
  const visit = (items: Node[]) => {
    for (const item of items) {
      if (/reasoning|thinking/.test(item.type ?? "")) continue;
      if (source === "llm_responses" || source === "passthrough") {
        if (item.type !== "message") continue;
        for (const section of nodes(item.sections)) {
          if (section.text) text.push(section.text);
          add(section.annotations);
        }
      } else if (serpAio && item.type === "ai_overview") {
        // 구글 AI 개요·AI 모드: 상위 ai_overview 의 markdown 은 자식 본문 + 출처 이름(평문)·링크를 합친 것이라 쓰지 않는다
        // (출처 이름이 브랜드 언급으로 잡히던 오탐, codex 12-06 MED 실응답 재현). 자식마다 text → 없으면 링크 뺀 markdown.
        // 자식에서 글자를 하나도 못 뽑았을 때만 상위 markdown(링크 제거)으로 대체 — 본문 없는 자식 하나가 답변 전체를 지우지 않게(3차 MED).
        add(item.sources);
        add(item.references);
        const before = text.length;
        collectAio(nodes(item.items));
        // ⚠️ 상위 대체는 출처명이 평문으로 섞일 수 있다(링크만 걷어 낸다) — 자식에서 아무 글자도 못 뽑은 드문 경우에만 쓴다.
        if (text.length === before) {
          const t = aioText(item);
          if (t) text.push(t);
        }
      } else {
        if (item.text || item.markdown)
          text.push(item.text || item.markdown || "");
        add(item.sources);
        add(item.references);
        add(item.annotations);
        add(item.groundingChunks);
        add(item.grounding_chunks);
        if (item.type === "url_citation") add([item]);
        visit(nodes(item.items));
        visit(nodes(item.sections));
      }
    }
  };
  for (const result of nodes(response.tasks?.[0]?.result)) {
    // AI Mode 응답도 같은 ai_overview 항목으로 온다(12-06 실측: serp/google/ai_mode, ko-KR).
    if (engine === "ai_overviews" || engine === "google_ai_mode") {
      const aio = nodes(result.items).filter(
        (item) => item.type === "ai_overview",
      );
      visit(aio);
    } else {
      visit(nodes(result.items));
      add(result.sources);
      add(result.groundingChunks);
      add(result.grounding_chunks);
    }
  }
  const answerText = text.join("\n").trim();
  // Retain result payloads only: task request echoes and authentication headers are omitted.
  return {
    engine,
    source,
    status: answerText ? "ok" : "no_result",
    answerText,
    citations,
    raw: sanitizeVendorResponse(response.tasks?.[0]?.result ?? []),
    costKrw: 0,
    taskId: response.tasks?.[0]?.id ?? undefined,
  };
}
