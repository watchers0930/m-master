import type { SourceRanking } from "@/types/visibility-overview";
import { citationHost } from "./normalize";
export type SourceGroup = { url: string; domain: string | null; count: number };
export function sourceRanking(groups: SourceGroup[]): SourceRanking {
  const hosts = new Map<string, { count: number; ownCount: number }>(); let excludedItems = 0;
  for (const item of groups) {
    const host = citationHost(item.url); if (!host) { excludedItems += item.count; continue; }
    const count = hosts.get(host) ?? { count: 0, ownCount: 0 };
    count.count += item.count; if (host === item.domain) count.ownCount += item.count; hosts.set(host, count);
  }
  const ranked = [...hosts].sort(([a, x], [b, y]) => y.count - x.count || (a < b ? -1 : a > b ? 1 : 0)).map(([host, values], i) => ({ rank: i + 1, host, ...values }));
  return { hosts: ranked.slice(0, 50), own: ranked.filter((h) => h.ownCount > 0).slice(0, 10), hostCount: ranked.length, itemCount: ranked.reduce((s, h) => s + h.count, 0), excludedItems };
}
