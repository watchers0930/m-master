import type { Ga4Scope, Ga4Result } from '@/types/ga4';
import { runGa4 } from './run';
import { parseNum, periodToDates } from './_internal';

export async function fetchRealtime(scope?: Ga4Scope): Promise<Ga4Result<{ activeUsers: number; timestamp: string }>> {
  if (scope && !scope.streamId) return { status: 'unavailable', reason: 'unmapped' };
  const key = 'realtime';
  const result = await runGa4(scope, key, periodToDates('today'), async (client, property) => {
    const [res] = await client.runRealtimeReport({ property, metrics: [{ name: 'activeUsers' }] });
    return {
      activeUsers: parseNum(res.rows?.[0]?.metricValues?.[0]?.value),
      timestamp: new Date().toISOString(),
    };
  }, 30000);
  return result;
}

export { fetchPathMetrics, fetchMultiplePathMetrics, fetchMultiplePathSessionsByNaver } from './path-metrics';
export type { PathMetrics } from './path-metrics';
export { fetchDowChannelPattern } from './popular';
export type { DowChannelRow } from './popular';
export { fetchMonthlyVisitorsPair } from './monthly';
