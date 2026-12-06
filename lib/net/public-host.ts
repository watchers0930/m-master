// lib/net/public-host.ts — 외부로 요청을 보내기 전 '공개 주소인가' 확인(SSRF 방지). 의존성 없는 순수 모듈.
// SEO 진단(lib/seo/input.ts publicHost)·광고 랜딩 읽기(lib/ads/extensions/pages.ts)가 같이 쓴다.
// 이것은 빠른 사전 거절용이다. 실제 연결 순간의 주소 검사는 lib/net/safe-fetch.ts 가 한다(DNS 재바인딩 대비).
// ⚠️ SEO 진단(DataForSEO 가 대신 접속)은 우리 서버가 그 호스트에 접속하지 않으므로 사전 확인만으로 충분하다.
import { lookup } from "node:dns/promises";
import { isIP, BlockList } from "node:net";

const blocked = new BlockList();
for (const [ip, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  blocked.addSubnet(ip, prefix, "ipv4");
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
export function publicAddress(ip: string) {
  if (isIP(ip) === 4) return !blocked.check(ip, "ipv4");
  // Accept global unicast only; reject mapped IPv4 and transition/tunnel ranges.
  return (
    isIP(ip) === 6 &&
    globalV6.check(ip, "ipv6") &&
    !/^(2001:(?:0:|db8:)|2002:)/i.test(ip)
  );
}
/** 공개 호스트면 true. 점 없는 이름·특수 접미사·DNS 실패·사설/루프백/메타데이터 등 비공개 주소가 하나라도 있으면 false. */
export async function isPublicHost(host: string): Promise<boolean> {
  if (!host.includes(".") || /\.(local|internal|localhost|test|invalid)$/i.test(host)) return false;
  if (isIP(host)) return publicAddress(host);
  try {
    // DNS 가 답하지 않아도 크론이 멈추지 않게 3초 제한(codex 5차 MED).
    const addresses = await Promise.race([
      lookup(host, { all: true }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("lookup_timeout")), 3000)),
    ]);
    return addresses.length > 0 && addresses.every((a) => publicAddress(a.address));
  } catch {
    return false;
  }
}
