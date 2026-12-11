// lib/ads/extensions/image-apply.ts — 이미지 확장소재 등록(파워링크 이미지 1장 · 이미지형 서브링크 3장). 대장이 화면에서 누른 등록 = 승인.
// 네이버 공식(searchad-apidoc #1530·#1556, 12-11 실측 4514): POST /ncc/ad-extensions/create 한 번에 업로드+생성,
//   imagePath = "data:image/png;filename:<이름>;base64,<데이터>"(filename 필수), 정확히 640×640 · PNG/JPEG · 5MB 이하, 서브링크는 정확히 3장.
// 절차: 스위치·계정 → 이미지 검사(PNG 서명·640×640·5MB·서브링크 3장 서로 다름) → 랜딩 호스트 → 이름·주소 린트(텍스트 서브링크와 같은 규칙)
//   → 링크 생존 → 네이버 목록 1회 → ensureExtension(apply.ts — 점유·1회 전송·불확실 시 재전송 금지·유형당 2개 한도 그대로).
// DB 점유 행에는 이미지 대신 sha256만 남긴다(stored). 원장(oplog)도 본문 해시만 남는다.
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { base64ToBytes, readPngDimensions } from "@/lib/image/png";
import type { AdImageRegisterInput } from "@/schemas/ads-image-draft";
import { withAccountClient } from "../account-core";
import { assertExecutionEnabled } from "../execution";
import { AdsHttpError, unexpectedNaverResponse } from "../http";
import { readLandingUrl } from "../landing";
import { assertReady, ensureExtension, invalidExtension, listNaverExtensions, loadOwnedGroup, type ExtensionDeps, type ExtensionOutcome } from "./apply";
import { OUTPUT_MAX_BYTES, OUTPUT_SIZE_PX } from "./image-slots";
import { deadLinks } from "./pages";
import { hostOf, lintExtensions, type ExtensionBody } from "./rules";

export const IMAGE_CREATE_PATH = "/ncc/ad-extensions/create";

const badImage = (message: string, index: number | null) => new AdsHttpError("ads_image_invalid", message, 422, { index });

/** base64 → PNG 바이트 검사. 화면이 canvas로 640 PNG를 만들지만 서버가 다시 본다(입력 위조 대비). */
export function checkRegisterImage(b64: string, index: number | null): { b64: string; sha256: string } {
  const bytes = base64ToBytes(b64);
  if (!bytes) throw badImage("이미지 데이터 형식이 올바르지 않습니다.", index);
  if (bytes.byteLength > OUTPUT_MAX_BYTES) throw badImage("이미지가 5MB를 넘습니다.", index);
  const size = readPngDimensions(bytes);
  if (!size) throw badImage("PNG 이미지가 아닙니다.", index);
  if (size.width !== OUTPUT_SIZE_PX || size.height !== OUTPUT_SIZE_PX) throw badImage(`이미지는 정확히 ${OUTPUT_SIZE_PX}×${OUTPUT_SIZE_PX}여야 합니다(받은 크기 ${size.width}×${size.height}).`, index);
  return { b64, sha256: createHash("sha256").update(bytes).digest("hex") };
}

/** 네이버가 요구하는 data URI(filename 필수, 쉼표·세미콜론 없는 이름). */
export function imageDataUri(b64: string, fileName: string): string {
  return `data:image/png;filename:${fileName};base64,${b64}`;
}

export function buildImageBody(input: AdImageRegisterInput): ExtensionBody {
  if (input.type === "POWER_LINK_IMAGE") {
    const img = checkRegisterImage(input.image, null);
    return { type: input.type, path: IMAGE_CREATE_PATH, adExtension: { imagePath: imageDataUri(img.b64, "powerlink.png") }, stored: { sha256: img.sha256 } };
  }
  const imgs = input.items.map((item, i) => checkRegisterImage(item.image, i));
  if (new Set(imgs.map((x) => x.sha256)).size !== imgs.length) throw badImage("이미지형 서브링크 3장은 서로 다른 이미지여야 합니다(같은 이미지가 있으면 노출이 제한됩니다).", null);
  return {
    type: input.type, path: IMAGE_CREATE_PATH,
    adExtension: input.items.map((item, i) => ({ name: item.name.trim(), final: item.final.trim(), imagePath: imageDataUri(imgs[i].b64, `sublink${i + 1}.png`) })),
    stored: input.items.map((item, i) => ({ name: item.name.trim(), final: item.final.trim(), sha256: imgs[i].sha256 })),
  };
}

export async function applyImageExtension(ownerId: string, groupId: string, input: AdImageRegisterInput, deps: ExtensionDeps = {}): Promise<{ outcome: ExtensionOutcome }> {
  const { group, account } = await loadOwnedGroup(ownerId, groupId);
  assertExecutionEnabled();
  assertReady(account);
  const body = buildImageBody(input); // 네이버 호출 전에 이미지 검사(위반이면 쓰기 0)
  const now = (deps.now ?? (() => new Date()))();
  const outcome = await withAccountClient(account, deps, async (client) => {
    if (input.type === "IMAGE_SUB_LINKS") {
      const host = hostOf(await readLandingUrl(client, account.businessChannelId));
      if (!host) throw unexpectedNaverResponse();
      const links = input.items.map((x) => ({ name: x.name, url: x.final }));
      const issues = lintExtensions({ subLinks: links }, host);
      if (issues.length) throw invalidExtension(issues);
      const dead = await deadLinks(links.map((l) => l.url.trim()), host, deps.fetchPage);
      if (dead.length) throw new AdsHttpError("sub_link_unreachable", `열리지 않는 서브링크 주소가 있습니다: ${dead.slice(0, 2).join(", ")}`, 422, { count: dead.length });
    }
    return ensureExtension({ client, account, group, naver: await listNaverExtensions(client, group.naverId), now }, body);
  });
  await prisma.auditLog.create({
    data: { actor: ownerId, targetType: "ad_group", targetId: group.id, action: "ads.extension_create",
      payload: { outcomes: [{ type: outcome.type, result: outcome.result, naverCode: outcome.naverCode ?? null }], image: true } },
  });
  return { outcome };
}
