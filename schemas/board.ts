// schemas/board.ts — 실행 보드 API 입력 검증(minteq 설계 §3.1~§3.4, 서버 검증 정본). 모르는 필드는 거부(strict).
import { z } from "zod";
import { entityId } from "@/schemas/id";
import { adsExtensionApplySchema } from "@/schemas/ads-extension";

export const BOARD_SECTIONS = ["domain", "ads"] as const;
export const ACTION_TYPES = ["seo_reaudit", "ads_extend_group", "ads_extensions"] as const;
const itemKey = z.string().min(1).max(200).regex(/^[a-z0-9_]+:[A-Za-z0-9_:-]+$/, "유효하지 않은 항목 키");
const cursor = z.string().min(1).max(200);
const limit = z.coerce.number().int().min(1).max(50).default(20);

export const boardQuerySchema = z
  .strictObject({ section: z.enum(BOARD_SECTIONS), domainId: entityId.optional(), cursor: cursor.optional(), limit })
  .refine((v) => v.section !== "domain" || !!v.domainId, { message: "도메인 항목은 domainId가 필요합니다." });
export type BoardQuery = z.infer<typeof boardQuerySchema>;

/** 확장소재 미리보기는 승인할 내용이 있어야 해시를 만들 수 있다 — extensions(JSON 문자열, 등록 본문과 같은 형태)를 선택으로 받는다. */
export const boardPreviewQuerySchema = z.strictObject({
  itemKey,
  actionType: z.enum(ACTION_TYPES),
  extensions: z.string().max(8000).optional(),
});

export const boardActionInputSchema = z.strictObject({ extensions: adsExtensionApplySchema });
export type BoardActionInput = z.infer<typeof boardActionInputSchema>;

export const boardActionSchema = z.strictObject({
  itemKey,
  actionType: z.enum(ACTION_TYPES),
  previewHash: z.string().regex(/^[0-9a-f]{64}$/, "previewHash 형식이 아닙니다."),
  idempotencyKey: z.uuid(),
  confirm: z.literal(true, { message: "실행 승인(confirm: true)이 필요합니다." }),
  input: boardActionInputSchema.optional(),
});
export type BoardActionBody = z.infer<typeof boardActionSchema>;

export const boardActionListSchema = z
  .strictObject({ domainId: entityId.optional(), itemKey: itemKey.optional(), cursor: entityId.optional(), limit })
  .refine((v) => !!v.domainId || !!v.itemKey, { message: "domainId 또는 itemKey가 필요합니다." });
export type BoardActionListQuery = z.infer<typeof boardActionListSchema>;
