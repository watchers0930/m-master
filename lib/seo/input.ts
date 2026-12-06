import { isPublicHost } from "@/lib/net/public-host";
import { normalizeHost } from "@/lib/visibility/normalize";
import { VisibilityError } from "@/lib/visibility/http";
export async function readJson(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new SyntaxError("body required");
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 32768) {
        await reader.cancel();
        throw new SyntaxError("body too large");
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(Buffer.concat(parts).toString("utf8"));
}
export { publicAddress } from "@/lib/net/public-host";
export async function publicHost(value: string) {
  const host = normalizeHost(value);
  if (!(await isPublicHost(host)))
    throw new VisibilityError(
      "bad_request",
      "공개 도메인만 진단할 수 있습니다.",
      400,
    );
  return host;
}
