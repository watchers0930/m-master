import type { SourceFreshness } from '@/types/consulting-weekly';
export function freshness(source: SourceFreshness['source'], at: string | null, checkedAt: string, state?: 'error' | 'not_connected', newerAttempt: SourceFreshness['newerAttempt'] = null): SourceFreshness {
  if (state) return { source, state, observedAt: null, ageDays: null, newerAttempt };
  if (!at) return { source, state: 'never_collected', observedAt: null, ageDays: null, newerAttempt };
  const age = Date.parse(checkedAt) - Date.parse(at);
  if (age < -300000) return { source, state: 'future', observedAt: at, ageDays: null, newerAttempt };
  return { source, state: age > 14 * 86400000 ? 'stale' : 'fresh', observedAt: at, ageDays: Math.floor(Math.max(0, age) / 86400000), newerAttempt };
}
