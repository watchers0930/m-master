// 블록 하단의 출처·기간·수집시각과 품질 안내. 모든 수치 블록이 같은 형식을 쓴다(설계 §5.1).
import type { Ga4Block } from '@/types/ga4';
import type { AdsSummary, DateRange } from '@/types/marketing-performance';
import { ga4Notes, kstStamp, NOT_AVAILABLE, rangeText, shortDate } from './performance-text';

interface Props { source: string; range?: DateRange; stamp?: string; notes?: string[] }

export function BlockMeta({ source, range, stamp, notes = [] }: Props) {
  const line = [source, range && rangeText(range), stamp].filter(Boolean).join(' · ');
  return (
    <div style={{ fontSize: 12, color: 'var(--sub)', lineHeight: 1.6 }}>
      <p>{line}</p>
      {notes.length > 0 && (
        <ul style={{ paddingLeft: 16, listStyle: 'disc' }}>
          {[...new Set(notes)].map((note) => <li key={note}>{note}</li>)}
        </ul>
      )}
    </div>
  );
}

export function Ga4Meta({ block, range, notes = [] }: { block: Ga4Block<unknown>; range: DateRange; notes?: string[] }) {
  if (block.state !== 'ok') return null;
  return (
    <BlockMeta source={`GA4 기준(${block.host})`} range={range} stamp={`수집 ${kstStamp(block.collected_at)}`} notes={[...notes, ...ga4Notes(block.meta)]} />
  );
}

const MAX_NAMES = 3;
const MAX_DAYS = 5;

/** 광고 수치의 포함 계정·수집 상태. 누락일을 0으로 읽지 않도록 날짜를 밝힌다 */
export function AdsMeta({ ads, range }: { ads: AdsSummary; range: DateRange }) {
  const { missing_days: missing, serving_since: since, complete } = ads.coverage;
  // 가장 오래된 수집시각 — 한 계정이라도 뒤처지면 그 시각까지만 믿을 수 있다. 한 번도 수집하지 않은 계정이 있으면 '—'
  const stamps = ads.accounts.map((a) => a.stats_synced_at);
  const oldest = stamps.length === 0 || stamps.includes(null) ? null : stamps.reduce((a, b) => (a! < b! ? a : b));
  const names = ads.accounts.slice(0, MAX_NAMES).map((a) => a.label).join(', ');
  const rest = ads.accounts.length - MAX_NAMES;

  const notes: string[] = [];
  if (names) notes.push(`포함 계정: ${names}${rest > 0 ? ` 외 ${rest}개` : ''}`);
  if (since && since > range.from) notes.push(`광고 시작 ${since}. 그 전 날짜는 비용 0입니다`);
  if (missing.length > 0) {
    notes.push(`수집을 확인하지 못한 날짜 ${missing.length}일(${missing.slice(0, MAX_DAYS).map(shortDate).join(', ')}${missing.length > MAX_DAYS ? ' 외' : ''}). 합계에서 빠졌을 수 있습니다`);
    if (missing.includes(range.to)) notes.push('어제 광고 성과는 오전 6시에 수집됩니다');
  } else if (!complete) notes.push('일부 날짜의 수집을 확인하지 못했습니다');

  return (
    <BlockMeta source="네이버 광고 기준(MINTEQ 등록 캠페인)" range={range} stamp={`수집 ${oldest ? kstStamp(oldest) : NOT_AVAILABLE}`} notes={notes} />
  );
}
