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
  /** text 가 있으면 그대로, 없으면 markdown 에서 링크 문법을 걷어 낸 글자(링크 주소는 인용으로, 링크 글자는 답변에서 뺀다). */
  const aioText = (node: Node): string => {
    if (typeof node.text === "string" && node.text.trim()) return node.text.trim();
    if (typeof node.markdown !== "string") return "";
    return node.markdown
      .replace(/\[{1,2}[^\]]*\]{1,2}\(([^)\s]+)\)/g, (_m, url: string) => { add([{ url }]); return ""; })
      .replace(/\s+/g, " ").trim();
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
        for (const child of nodes(item.items)) {
          const t = aioText(child);
          if (t) text.push(t);
          add(child.sources);
          add(child.references);
        }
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
