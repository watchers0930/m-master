// app/(dashboard)/ads/components/TrackingCard.tsx
// 광고 계정 전환 추적(4.5단계): 공통키·전환 유형 입력 → 고객사 개발자에게 줄 설치 코드 → 설치 확인(지금 확인 + 매일 06:30 크론).
// MINTEQ 는 고객사 사이트에 코드를 심지 않는다(코드·배포는 고객사 소유) — 만들고, 확인하고, 경고만 한다.
'use client';

import { useMemo, useState } from 'react';
import { errorView } from '@/lib/api/ads-format';
import { buildInstallSnippets } from '@/lib/ads/tracking/snippet';
import { CONVERSION_TYPES, MAX_CONVERSION_TYPES, WCS_KEY_RE } from '@/lib/ads/tracking/spec';
import { useConversionTracking } from '@/hooks/useConversionTracking';
import type { AdAccountDTO } from '@/types/ads';
import { Card, Notice, info, subText } from './ui';
import { trackingStatusLabel, verificationDetail } from '../tracking-view';

const MAIN = CONVERSION_TYPES.filter((t) => t.reported && !t.code.startsWith('custom'));
const OTHER = CONVERSION_TYPES.filter((t) => !MAIN.includes(t));

/** 유입 쿠키 도메인 = 랜딩 호스트에서 www. 를 뗀 값(확인 기록이 없으면 비움 — 코드에 자리표시자로 남긴다). */
function rootDomainOf(url: string | null | undefined): string | null {
  try { return url ? new URL(url).hostname.replace(/^www\./, '') : null; } catch { return null; }
}

export function TrackingCard({ account }: { account: AdAccountDTO }) {
  const { save, check } = useConversionTracking(account.id);
  const saved = account.tracking;
  const [wcsKey, setWcsKey] = useState(saved.wcsKey ?? '');
  const [types, setTypes] = useState<string[]>(saved.conversionTypes);
  const [showOther, setShowOther] = useState(saved.conversionTypes.some((c) => OTHER.some((t) => t.code === c)));
  const [testMode, setTestMode] = useState(true);
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);

  const key = wcsKey.trim();
  const keyValid = key === '' || WCS_KEY_RE.test(key);
  const dirty = key !== (saved.wcsKey ?? '') || types.join() !== saved.conversionTypes.join();
  const root = rootDomainOf(saved.check?.url);
  const snippets = useMemo(() => {
    if (!saved.wcsKey) return null;
    try { return buildInstallSnippets({ wcsKey: saved.wcsKey, rootDomain: root ?? 'example.com', types: saved.conversionTypes, test: testMode }); } catch { return null; }
  }, [saved.wcsKey, saved.conversionTypes, root, testMode]);

  const toggle = (code: string) => setTypes((prev) => prev.includes(code) ? prev.filter((c) => c !== code) : prev.length >= MAX_CONVERSION_TYPES ? prev : [...prev, code]);
  const onSave = () => {
    setNotice(null);
    save.mutate({ wcsKey: key === '' ? null : key, conversionTypes: types }, {
      onSuccess: () => setNotice({ text: '저장했습니다. 고객사 사이트에 아래 코드를 넣은 뒤 \'지금 확인\'을 누르세요.', ok: true }),
      onError: (e) => setNotice({ text: errorView(e).message, ok: false }),
    });
  };
  const onCheck = () => {
    setNotice(null);
    check.mutate(undefined, { onError: (e) => setNotice({ text: errorView(e).message, ok: false }) });
  };
  const status = saved.check?.status ?? (saved.wcsKey ? null : 'not_configured');
  // 설치(사이트 HTML)와 검증(네이버 집계 전환)을 구분한다 — 판정은 isTrackingTrusted 단일 출처(minteq 설계 §2.2).
  const verification = account.trackingVerification;
  const { text: statusText, trusted } = trackingStatusLabel(saved.check, verification, !!saved.wcsKey);
  const statusColor = trusted ? 'var(--green-700)' : 'var(--amber-700)';

  return (
    <Card title="전환 추적(네이버 광고)" right={<span style={{ fontSize: 12, fontWeight: 700, color: statusColor }}>{statusText}</span>}>
      <div style={subText}>
        네이버 광고 → 도구 → 전환 추적 관리에 보이는 공통키(s_로 시작)를 넣고, 측정할 전환을 고르세요. 설치는 고객사 사이트 개발자가 합니다.
        {saved.check && <> 마지막 확인 {new Date(saved.check.checkedAt).toLocaleString('ko-KR')}{saved.check.url ? ` · ${saved.check.url}` : ''}</>}
        {saved.check?.status === 'mismatch' && <> · 페이지에서 찾은 키: {saved.check.foundKeys.join(', ')}</>}
      </div>
      {saved.wcsKey && <div style={subText}>네이버 집계 검증: {verificationDetail(verification)}</div>}
      <label style={{ display: 'grid', gap: 6 }}>
        <span style={{ fontSize: 13, fontWeight: 600 }}>공통키</span>
        <input className="form-field" value={wcsKey} onChange={(e) => setWcsKey(e.target.value)} placeholder="s_xxxxxxxxxxxx" autoComplete="off" spellCheck={false} />
        {!keyValid && <span style={{ fontSize: 12, color: '#b91c1c' }}>공통키 형식이 올바르지 않습니다(s_로 시작하는 영문·숫자).</span>}
      </label>
      <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 8 }}>
        <legend style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>측정할 전환(최대 {MAX_CONVERSION_TYPES}개)</legend>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          {(showOther ? CONVERSION_TYPES : MAIN).map((t) => (
            <label key={t.code} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
              <input type="checkbox" checked={types.includes(t.code)} onChange={() => toggle(t.code)} />
              {t.label}{!t.reported && <span style={subText}>(광고 보고서 미제공)</span>}
            </label>
          ))}
        </div>
        <button type="button" className="btn btn-ghost" style={{ justifySelf: 'start' }} onClick={() => setShowOther((v) => !v)}>{showOther ? '주요 유형만 보기' : '그 밖의 유형 보기'}</button>
      </fieldset>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" className="btn btn-teal" disabled={!dirty || !keyValid || save.isPending} onClick={onSave}>{save.isPending ? '저장 중…' : '저장'}</button>
        <button type="button" className="btn btn-ghost" disabled={!saved.wcsKey || dirty || check.isPending} onClick={onCheck}>{check.isPending ? '사이트 확인 중…' : '지금 확인'}</button>
        {dirty && saved.wcsKey && <span style={subText}>바뀐 내용을 저장한 뒤 확인할 수 있습니다.</span>}
      </div>
      {notice && <Notice view={info(notice.text)} tone={notice.ok ? 'ok' : 'error'} />}
      {status === 'via_gtm' && <Notice view={info('구글 태그 관리자를 쓰는 사이트입니다. 태그 관리자 안에 네이버 공통 스크립트가 있는지 직접 확인하세요.')} tone="warn" />}
      {snippets && (
        <div style={{ display: 'grid', gap: 10 }}>
          <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
            <input type="checkbox" checked={testMode} onChange={(e) => setTestMode(e.target.checked)} />
            테스트용 코드(test_ 붙임) — 검수가 끝나면 끄고 실제 코드로 바꾸세요. 실제 전환을 한 번 보내면 옛 전환 스크립트 집계가 영구히 걸러집니다.
          </label>
          {!root && <span style={subText}>사이트 도메인을 아직 모릅니다. 코드의 example.com 을 실제 도메인으로 바꾸거나 &apos;지금 확인&apos;을 먼저 누르세요.</span>}
          <CodeBlock title="1. 공통 스크립트 — 모든 페이지에(전환 코드보다 먼저)" code={snippets.common} />
          {snippets.conversions.map((c) => <CodeBlock key={c.code} title={`2. ${c.label} — 그 전환이 끝나는 화면에서`} code={c.snippet} />)}
        </div>
      )}
    </Card>
  );
}

function CodeBlock({ title, code }: { title: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => { void navigator.clipboard?.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); };
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <span style={{ fontSize: 13, fontWeight: 600 }}>{title}</span>
        <button type="button" className="btn btn-ghost" onClick={copy}>{copied ? '복사됨' : '복사'}</button>
      </div>
      <pre style={{ margin: 0, padding: 12, background: 'var(--surface-2, #f6f7f9)', borderRadius: 8, fontSize: 12, overflowX: 'auto', whiteSpace: 'pre' }}>{code}</pre>
    </div>
  );
}
