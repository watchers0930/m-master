// lib/seo/direct/types.ts — 직접 확인 작업(seo_direct)의 저장 형태(SeoTask.resultCheckpoint)와 입력. collect(쓰기)·judge(읽기)·run(저장)이 공용.
// 저장본은 256KB 상한(lib/seo/tasks.ts 와 같다) — 링크 주소는 표(links)에 한 번만 두고 페이지는 번호로 가리킨다(같은 링크가 여러 페이지에 반복돼도 커지지 않게).
import { z } from "zod";

/** 작업 이름(SeoTask.operation) — FREE_OPERATIONS(lib/seo/adapters/metric-contract.ts)에 들어 있다. */
export const DIRECT_OPERATION = "seo_direct";

export const DIRECT_REASONS = ["blocked_address", "cross_host_redirect", "too_many_redirects", "timeout", "deadline",
  "too_large", "read_failed", "http_5xx", "unparseable", "not_html", "partial", "not_checked"] as const;
const reason = z.enum(DIRECT_REASONS).nullable();
const status = z.number().int().min(100).max(999).nullable();
const url = z.string().max(2048);

export const robotsEntrySchema = z.object({
  origin: z.string().max(300),
  httpStatus: status,
  reason,
  basis: z.enum(["absent", "parsed"]).nullable(),
  verdicts: z.array(z.object({ url, allowed: z.boolean().nullable(), line: z.number().int().positive().nullable() })).max(20),
});
export const httpsEntrySchema = z.object({ url, httpStatus: status, location: url.nullable(), reason });
export const pageEntrySchema = z.object({
  url,
  finalUrl: url.nullable(),
  httpStatus: status,
  reason,
  contentType: z.string().max(100).nullable(),
  xRobots: z.string().max(300).nullable(),
  html: z.object({
    metaRobots: z.array(z.string().max(300)).max(10),
    headings: z.array(z.number().int().min(1).max(6)).max(200),
    jsonLd: z.object({ blocks: z.number().int().nonnegative(), errors: z.number().int().nonnegative() }),
    microdata: z.boolean(),
    /** 링크 표(links) 번호. */
    links: z.array(z.number().int().nonnegative()).max(20),
    /** 페이지 상한(20개)이나 작업 상한(120개)으로 확인하지 않은 내부 링크 수. */
    unchecked: z.number().int().nonnegative(),
  }).nullable(),
});
export const linkEntrySchema = z.object({ url: z.string().max(512), httpStatus: status, reason, checked: z.boolean() });

export const directCheckpointSchema = z.object({
  kind: z.literal("seo_direct"),
  version: z.literal(1),
  observedAt: z.iso.datetime(),
  userAgent: z.string().max(200),
  runs: z.number().int().nonnegative(),
  robots: z.array(robotsEntrySchema).max(4),
  httpsRedirect: z.array(httpsEntrySchema).max(20),
  pages: z.array(pageEntrySchema).max(20),
  links: z.array(linkEntrySchema).max(120),
  done: z.boolean(),
});
export type DirectCheckpoint = z.infer<typeof directCheckpointSchema>;
export type PageEntry = z.infer<typeof pageEntrySchema>;
export type LinkEntry = z.infer<typeof linkEntrySchema>;

export interface DirectInput { host: string; urls: string[] }

/** 저장본을 읽는다. 다른 작업의 저장본이거나 형식이 깨졌으면 null(처음부터 다시 확인). */
export function parseDirectCheckpoint(value: unknown): DirectCheckpoint | null {
  const r = directCheckpointSchema.safeParse(value);
  return r.success ? r.data : null;
}
