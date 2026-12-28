import { BLOG_UTM, UTM_INTRODUCED_ON } from '@/lib/utm';
import type { SourceChannel, SourcesData } from '@/types/marketing-performance';
const labels: Record<SourceChannel, string> = { ads: '광고', blog: '블로그', press: '보도자료', ai: 'AI', search: '검색', direct: '직접', other: '기타 / 미분류' };
const pressHosts: string[] = [];
export function classifyChannel(group: string, sourceMedium: string): SourceChannel {
  group = group.trim().toLowerCase();
  const value = sourceMedium.trim().toLowerCase();
  const at = value.lastIndexOf(' / ');
  const source = at < 0 ? value : value.slice(0, at).trim();
  const medium = at < 0 ? '' : value.slice(at + 3).trim();
  if (source === 'naver' && medium === 'cpc') return 'ads';
  if ((source === BLOG_UTM.source && medium === BLOG_UTM.medium) || (source === 'blog.naver.com' && medium === 'referral')) return 'blog';
  if (medium === 'referral' && pressHosts.includes(source)) return 'press';
  if (group === 'ai assistant' || group === 'ai assistants' || medium === 'ai-assistant') return 'ai';
  if (group === 'organic search') return 'search';
  if (group === 'direct') return 'direct';
  return 'other';
}
export function aggregateSources(sessions: [string,string,number][], signups: [string,string,number][], totals: { sessions: number; sign_up: number }, partial: boolean, from: string): SourcesData {
  const rows = (Object.keys(labels) as SourceChannel[]).map(channel => ({ channel, label: labels[channel], sessions: 0, sign_up: 0, session_share: null as number | null }));
  for (const [group, sm, count] of sessions) rows.find(r => r.channel === classifyChannel(group, sm))!.sessions += count;
  for (const [group, sm, count] of signups) rows.find(r => r.channel === classifyChannel(group, sm))!.sign_up += count;
  for (const row of rows) row.session_share = totals.sessions ? row.sessions / totals.sessions : null;
  const unallocated = { sessions: totals.sessions - rows.reduce((n,r) => n+r.sessions, 0), sign_up: totals.sign_up - rows.reduce((n,r) => n+r.sign_up, 0) };
  return { rows, totals, unallocated, partial: partial || !!unallocated.sessions || !!unallocated.sign_up, before_utm: from < UTM_INTRODUCED_ON };
}
