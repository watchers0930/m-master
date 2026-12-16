/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, process, __dirname, URLSearchParams, crypto */
// 실행 보드(minteq 설계 §3.1~§3.4·§4.5·§7 '보드') — 실DB(PGlite) + 라우트 직접 호출. 기존 서비스(runAudit·createProposal·applyExtensions)는
// 모의로 바꿔 호출 횟수·인자만 본다(유료·네이버 호출 없음).
// 계약: confirm 누락 → 400, previewHash 불일치 → 409(새 미리보기 동봉), 같은 멱등키 재요청 → 같은 기록(서비스 1회), 다른 내용 + 같은 키 → 409,
// 타인 itemKey → 404, 실행 중 중복 → 409(10분 지난 것은 uncertain으로만), 속도 제한 → 429, 비교 불가 사유, 확장소재 승인 범위(내용 해시),
// 실행 스위치 꺼짐 → 503 ads_paused, 목록은 항목 수와 무관한 쿼리 수.
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { setupAdsDb, request } = require('../../ads/__tests__/fixtures/ads-db.cjs');
const packageDir = process.env.PGLITE_SOCKET_PACKAGE;
const root = path.resolve(__dirname, '../../..');

const calls = { runAudit: [], createProposal: [], applyExtensions: [] };
let client;
const stub = (rel, exports) => { require.cache[require.resolve(path.join(root, rel))] = { exports }; };
stub('lib/seo/audit.ts', {
  processAudit: async () => {},
  runAudit: async (ownerId, input, scope) => {
    calls.runAudit.push({ ownerId, input, scope });
    const row = await client.seoAudit.create({ data: { domainId: input.domainId, scope, mode: input.mode ?? 'instant', runKey: input.runKey, configHash: 'h', frozenConfig: { ...input, scope } } });
    return { data: { id: row.id }, reused: false };
  },
});
stub('lib/ads/proposals.ts', {
  createProposal: async (ownerId, input) => {
    calls.createProposal.push({ ownerId, input });
    const acc = await client.adAccount.findFirstOrThrow({ where: { id: input.accountId } });
    return client.adProposal.create({ data: { ownerId: acc.ownerId, adAccountId: acc.id, kind: input.kind, targetAdgroupId: input.targetAdgroupId, status: 'pending_review', payload: { groups: [] } }, select: { id: true } });
  },
});
stub('lib/ads/extensions/apply.ts', {
  applyExtensions: async (ownerId, groupId, input) => {
    calls.applyExtensions.push({ ownerId, groupId, input });
    return { outcomes: [{ type: 'HEADLINE', result: 'created', naverId: 'ext-1' }] };
  },
});

const check = (key, status, extra = {}) => ({ key, label: key, status, weight: 5, detail: `${key} ${status}`, evaluatedSamples: 10, failedSamples: status === 'pass' ? 0 : 1, affectedUrls: ['https://shop.example.com/'], recommendation: `${key} 고치기`, ...extra });
const FROZEN = { mode: 'instant', paths: ['/'], engines: ['google', 'naver'], scope: 'full' };

test('실행 보드 on a real database', { skip: !packageDir && 'Set PGLITE_SOCKET_PACKAGE' }, async (t) => {
  const env = await setupAdsDb(packageDir);
  client = env.client;
  const { session } = env;
  const pricing = process.env.SEO_VERIFIED_PRICING_JSON;
  process.env.SEO_VERIFIED_PRICING_JSON = JSON.stringify(Object.fromEntries(['onpage_instant', 'labs_ranked', 'keywords_for_site'].map((op) =>
    [op, { usdPerUnit: 0.01, verifiedAt: new Date().toISOString(), markets: ['ko-KR'] }])));
  try {
    const board = require('../../../app/api/consulting/board/route.ts');
    const previewRoute = require('../../../app/api/consulting/board/preview/route.ts');
    const actions = require('../../../app/api/consulting/board/actions/route.ts');
    const call = async (p) => { const res = await p; return { status: res.status, body: await res.json() }; };
    const get = (mod, url, who = 'owner') => { session.user = who; return call(mod.GET(request('GET', url))); };
    const post = (body, who = 'owner') => { session.user = who; return call(actions.POST(request('POST', '/api/consulting/board/actions', body))); };
    const preview = (itemKey, actionType, who = 'owner', ext) =>
      get(previewRoute, `/api/consulting/board/preview?${new URLSearchParams({ itemKey, actionType, ...(ext ? { extensions: JSON.stringify(ext) } : {}) })}`, who);
    const uuid = () => crypto.randomUUID();

    const d1 = (await client.domain.create({ data: { ownerId: 'owner', url: 'shop.example.com' } })).id;
    const d2 = (await client.domain.create({ data: { ownerId: 'other', url: 'other.example.com' } })).id;
    const audit = (domainId, checks, extra = {}) => client.seoAudit.create({ data: {
      domainId, scope: 'full', mode: 'instant', status: 'completed', scoreVersion: 'v2', coverage: 0.95, checks, runKey: uuid(), configHash: 'c',
      frozenConfig: FROZEN, completedAt: new Date(), ...extra } });
    await audit(d1, [check('https_redirect', 'fail'), check('robots_allowed', 'pass'), check('heading_structure', 'warning')]);
    await audit(d2, [check('https_redirect', 'fail')]);
    const KEY = `seo_check:${d1}:https_redirect`, HEAD = `seo_check:${d1}:heading_structure`;

    await t.test('목록: 최신 진단의 fail·warning만 항목, GA4는 미연결(0·성공으로 표시하지 않음), 타인 도메인 404', async () => {
      const r = await get(board, `/api/consulting/board?section=domain&domainId=${d1}`);
      assert.equal(r.status, 200);
      const keys = r.body.data.items.map((i) => i.key);
      assert.deepEqual(keys, [KEY, HEAD, `ga4_setup:${d1}`]);
      const ga4 = r.body.data.items[2];
      assert.equal(ga4.evidence[0].state, 'not_connected');
      assert.equal(ga4.severity, 'unknown');
      assert.equal(r.body.data.items[0].actions[0].available, true);
      assert.equal((await get(board, `/api/consulting/board?section=domain&domainId=${d2}`)).status, 404);
      assert.equal((await get(board, '/api/consulting/board?section=domain')).status, 400, 'domain 섹션은 domainId 필수');
    });

    let hash;
    await t.test('미리보기: 비용(검증 단가)·변경·해시, 타인 itemKey 404', async () => {
      // codex 12-16 HIGH: 보드 재진단은 기술 진단으로 좁힌다 — 발견 뒤 예약되는 유료 작업이 없어 견적이 실제 상한
      assert.equal((await preview(HEAD, 'seo_reaudit')).body.data.target.refs.scope, 'technical');
      const r = await preview(KEY, 'seo_reaudit');
      assert.equal(r.status, 200);
      const p = r.body.data;
      assert.equal(p.cost.kind, 'seo_paid');
      assert.ok(p.cost.estimateKrw > 0);
      assert.match(p.previewHash, /^[0-9a-f]{64}$/);
      assert.equal(p.externalWrite, true);
      hash = p.previewHash;
      assert.equal((await preview(KEY, 'seo_reaudit')).body.data.previewHash, hash, '같은 근거면 같은 해시(견적 시각 무관)');
      assert.equal((await preview(KEY, 'seo_reaudit', 'other')).status, 404, '타인 itemKey');
      assert.equal((await preview(`seo_check:${d1}:https_redirect:x`, 'seo_reaudit')).status, 404, '형식이 틀린 키도 존재를 알려 주지 않는다');
      assert.equal((await preview('bad key', 'seo_reaudit')).status, 400);
      assert.equal((await preview(KEY, 'ads_extensions')).body.error.code, 'action_unavailable');
    });

    let first;
    await t.test('승인: confirm 누락 → 400, 해시 불일치 → 409 preview_changed(새 미리보기), 서비스 호출 0', async () => {
      const body = { itemKey: KEY, actionType: 'seo_reaudit', previewHash: hash, idempotencyKey: uuid() };
      assert.equal((await post(body)).status, 400);
      assert.equal((await post({ ...body, confirm: false })).status, 400);
      const bad = await post({ ...body, confirm: true, previewHash: '0'.repeat(64) });
      assert.deepEqual([bad.status, bad.body.error.code], [409, 'preview_changed']);
      assert.equal(bad.body.error.preview.previewHash, hash);
      assert.equal((await post({ ...body, confirm: true }, 'other')).status, 404, '타인 itemKey 실행');
      assert.equal(calls.runAudit.length, 0);
      assert.equal(await client.actionReview.count(), 0);
    });

    await t.test('실행 → 201, 같은 멱등키 재요청 → 같은 기록 200(서비스 1회), 다른 내용 + 같은 키 → 409', async () => {
      const body = { itemKey: KEY, actionType: 'seo_reaudit', previewHash: hash, idempotencyKey: uuid(), confirm: true };
      const r = await post(body);
      assert.equal(r.status, 201);
      first = r.body.data;
      assert.equal(first.status, 'executed');
      assert.equal(calls.runAudit.length, 1);
      assert.equal(calls.runAudit[0].input.runKey, `board-${first.id}`);
      assert.equal(calls.runAudit[0].input.trigger, undefined, '보드 실행은 정기 재진단 표시를 붙이지 않는다');
      assert.equal(first.resultRef.auditId, (await client.seoAudit.findFirst({ where: { runKey: `board-${first.id}` } })).id);
      assert.equal(first.comparison.measurement, 'pending');
      const again = await post(body);
      assert.deepEqual([again.status, again.body.data.id], [200, first.id]);
      assert.equal(calls.runAudit.length, 1, '재요청은 다시 실행하지 않는다');
      const mismatch = await post({ ...body, itemKey: HEAD });
      assert.deepEqual([mismatch.status, mismatch.body.error.code], [409, 'idempotency_mismatch']);
      const log = await client.auditLog.findFirst({ where: { action: 'board.action.execute', targetId: first.id } });
      assert.deepEqual(log.payload, { itemKey: KEY, actionType: 'seo_reaudit', status: 'executed' });
    });

    await t.test('전후 비교: 같은 조건 → comparable, 점수 기준 다름 → not_comparable(version_changed), 조건 다름 → conditions_changed', async () => {
      const after = first.resultRef.auditId;
      const list = async () => (await get(actions, `/api/consulting/board/actions?itemKey=${encodeURIComponent(KEY)}`)).body.data.items[0].comparison;
      assert.deepEqual([(await list()).measurement, (await list()).reasons], ['pending', ['delay']], '진단이 끝나기 전');
      await client.seoAudit.update({ where: { id: after }, data: { status: 'completed', scoreVersion: 'v2', coverage: 0.95, checks: [check('https_redirect', 'pass')], frozenConfig: FROZEN, completedAt: new Date() } });
      const c = await list();
      assert.equal(c.measurement, 'comparable');
      assert.equal(c.before[0].status, 'fail');
      assert.equal(c.after[0].status, 'pass');
      await client.seoAudit.update({ where: { id: after }, data: { scoreVersion: 'v1' } });
      assert.deepEqual([(await list()).measurement, (await list()).reasons], ['not_comparable', ['version_changed']]);
      await client.seoAudit.update({ where: { id: after }, data: { scoreVersion: 'v2', frozenConfig: { ...FROZEN, paths: ['/', '/a'] } } });
      assert.deepEqual((await list()).reasons, ['conditions_changed']);
      await client.seoAudit.update({ where: { id: after }, data: { frozenConfig: FROZEN, coverage: 0.89 } });
      assert.equal((await list()).measurement, 'not_comparable', '판정률 90% 미만');
      await client.seoAudit.update({ where: { id: after }, data: { coverage: 0.95, checks: [check('https_redirect', 'pass', { evaluatedSamples: 20 })] } });
      assert.deepEqual([(await list()).measurement, (await list()).reasons], ['caution', ['sample_changed']]);
      await client.seoAudit.delete({ where: { id: after } }); // 이후 단계의 기준 진단을 원래대로
      assert.equal((await get(actions, `/api/consulting/board/actions?domainId=${d1}`, 'other')).status, 404);
    });

    await t.test('실행 중 중복 → 409, 10분 넘은 재진단은 진단 행 대조(없으면 미시작 확정 → 새 실행), 속도 제한 60초 5회', async () => {
      const h = (await preview(HEAD, 'seo_reaudit')).body.data.previewHash;
      const stuck = await client.actionReview.create({ data: { ownerId: 'owner', domainId: d1, itemKey: HEAD, actionType: 'seo_reaudit', idempotencyKey: uuid(), previewHash: h, evidenceHash: 'e', preview: {}, baseline: [] } });
      const busy = await post({ itemKey: HEAD, actionType: 'seo_reaudit', previewHash: h, idempotencyKey: uuid(), confirm: true });
      assert.deepEqual([busy.status, busy.body.error.code], [409, 'action_in_progress']);
      const n = calls.runAudit.length;
      await client.auditLog.createMany({ data: Array.from({ length: 5 }, () => ({ actor: 'owner', action: 'board.action.reserve' })) });
      await client.actionReview.update({ where: { id: stuck.id }, data: { createdAt: new Date(Date.now() - 11 * 60_000) } });
      const limited = await post({ itemKey: HEAD, actionType: 'seo_reaudit', previewHash: h, idempotencyKey: uuid(), confirm: true });
      assert.deepEqual([limited.status, limited.body.error.code], [429, 'rate_limited']);
      await client.auditLog.deleteMany({ where: { action: 'board.action.reserve' } });
      const ok = await post({ itemKey: HEAD, actionType: 'seo_reaudit', previewHash: h, idempotencyKey: uuid(), confirm: true });
      assert.equal(ok.status, 201);
      const settled = await client.actionReview.findUnique({ where: { id: stuck.id } });
      assert.deepEqual([settled.status, settled.failCode], ['failed', 'reconciled_not_started'], 'runKey 진단이 없으면 유료 작업도 제출되지 않았다');
      assert.equal(calls.runAudit.length, n + 1, '멈춘 실행을 다시 돌리지 않고 새 승인 1건만');
    });

    // ── 광고(소유자 단위 섹션) ──
    const acc = await client.adAccount.create({ data: { ownerId: 'owner', naverCustomerId: '111', label: '꽃집', apiKeyEnc: 'x', secretKeyEnc: 'y', keyLast4: 'abcd', businessChannelId: 'bsn-1' } });
    const prop = await client.adProposal.create({ data: { ownerId: 'owner', adAccountId: acc.id, kind: 'new_campaign', status: 'applied', payload: { groups: [{ name: 'g', bidAmt: 100, keywords: [], creatives: [{ headline: 'h', description: 'd' }] }] } } });
    const group = await client.adGroup.create({ data: { ownerId: 'owner', adAccountId: acc.id, naverId: 'grp-1', name: `${prop.id}-g1`, proposalId: prop.id } });
    await client.adCreative.create({ data: { ownerId: 'owner', adAccountId: acc.id, proposalId: prop.id, naverId: 'ad-1', parentNaverId: 'grp-1', name: `mq-${prop.id}-g1-c0`, headline: 'h', description: 'd', inspectStatus: 'APPROVED' } });
    await client.adKeyword.create({ data: { ownerId: 'owner', adAccountId: acc.id, naverId: 'kw-1', parentNaverId: 'grp-1', name: 'k', keyword: '꽃배달' } });
    const GKEY = `ads_group_landing:${acc.id}:grp-1`;
    const EXT = { headline: '당일 배송', promo: '  첫 주문 할인 ' };

    await t.test('광고 목록: 전환 추적(계정)·도착 경로(그룹) 항목, 경로 없는 MINTEQ 소재 → warning', async () => {
      const r = await get(board, '/api/consulting/board?section=ads');
      const items = r.body.data.items;
      assert.deepEqual(items.map((i) => i.kind).sort(), ['ads_group_landing', 'conversion_tracking']);
      const g = items.find((i) => i.key === GKEY);
      assert.equal(g.severity, 'warning');
      assert.equal(g.settings[0].current, '비즈채널 주소(경로 없음) — UTM 없음');
      assert.deepEqual((await get(board, '/api/consulting/board?section=ads', 'outsider')).body.data.items, [], '광고 허용목록 밖은 빈 목록');
    });

    await t.test('목록 쿼리 수는 그룹 수와 무관(N+1 없음)', async () => {
      const exportsRef = require.cache[require.resolve(path.join(root, 'lib/prisma.ts'))].exports;
      let n = 0;
      exportsRef.prisma = client.$extends({ query: { $allModels: { $allOperations: ({ args, query }) => { n++; return query(args); } } } });
      try {
        await get(board, '/api/consulting/board?section=ads');
        const one = n;
        for (const i of [2, 3, 4]) {
          await client.adGroup.create({ data: { ownerId: 'owner', adAccountId: acc.id, naverId: `grp-${i}`, name: `g${i}` } });
          await client.adCreative.create({ data: { ownerId: 'owner', adAccountId: acc.id, naverId: `ad-${i}`, parentNaverId: `grp-${i}`, name: `x${i}`, headline: 'h', description: 'd' } });
        }
        n = 0;
        const r = await get(board, '/api/consulting/board?section=ads');
        assert.equal(r.body.data.items.length, 5);
        assert.equal(n, one, `그룹 1개 ${one}회 = 그룹 4개 ${n}회`);
      } finally { exportsRef.prisma = client; }
    });

    await t.test('그룹 확장 초안: AI 비용 미리 산정 불가(null+사유), 초안만 만들고 결과 참조 proposalId', async () => {
      const p = (await preview(GKEY, 'ads_extend_group')).body.data;
      assert.deepEqual([p.cost.kind, p.cost.estimateKrw], ['llm', null]);
      assert.ok(p.cost.unknownReason);
      const r = await post({ itemKey: GKEY, actionType: 'ads_extend_group', previewHash: p.previewHash, idempotencyKey: uuid(), confirm: true });
      assert.equal(r.status, 201);
      assert.deepEqual(calls.createProposal[0].input, { accountId: acc.id, kind: 'extend_group', targetAdgroupId: 'grp-1', seeds: ['꽃배달'] });
      assert.ok(r.body.data.resultRef.proposalId);
      assert.equal(r.body.data.comparison.measurement, 'pending', '제안이 적용되기 전');
    });

    await t.test('확장소재: 스위치 꺼짐 → 미리보기 409·실행 503 ads_paused, 승인과 다른 내용은 해시 불일치 409, 같은 내용만 실행', async () => {
      delete process.env.ADS_EXECUTION_ENABLED;
      assert.equal((await preview(GKEY, 'ads_extensions', 'owner', EXT)).body.error.code, 'action_unavailable');
      const off = await post({ itemKey: GKEY, actionType: 'ads_extensions', previewHash: 'a'.repeat(64), idempotencyKey: uuid(), confirm: true, input: { extensions: EXT } });
      assert.deepEqual([off.status, off.body.error.code], [503, 'ads_paused']);
      process.env.ADS_EXECUTION_ENABLED = 'true';
      assert.equal((await preview(GKEY, 'ads_extensions')).body.error.code, 'action_unavailable', '내용 없이는 승인할 수 없다');
      const p = (await preview(GKEY, 'ads_extensions', 'owner', EXT)).body.data;
      assert.equal(p.cost.kind, 'none');
      const changed = await post({ itemKey: GKEY, actionType: 'ads_extensions', previewHash: p.previewHash, idempotencyKey: uuid(), confirm: true, input: { extensions: { ...EXT, headline: '다른 제목' } } });
      assert.deepEqual([changed.status, changed.body.error.code], [409, 'preview_changed']);
      assert.equal(calls.applyExtensions.length, 0);
      const ok = await post({ itemKey: GKEY, actionType: 'ads_extensions', previewHash: p.previewHash, idempotencyKey: uuid(), confirm: true, input: { extensions: EXT } });
      assert.equal(ok.status, 201);
      assert.deepEqual(calls.applyExtensions[0], { ownerId: 'owner', groupId: group.id, input: { headline: '당일 배송', promo: '첫 주문 할인', subLinks: undefined } });
      await client.adExtension.create({ data: { ownerId: 'owner', adAccountId: acc.id, parentNaverId: 'grp-1', type: 'HEADLINE', content: { headline: '당일 배송' }, status: 'created', naverId: 'ext-1', inspectStatus: 'APPROVED' } });
      const rec = (await get(actions, `/api/consulting/board/actions?itemKey=${encodeURIComponent(GKEY)}&limit=1`)).body.data;
      assert.equal(rec.items[0].comparison.measurement, 'comparable');
      assert.ok(rec.nextCursor);
      assert.equal((await preview(GKEY, 'ads_extensions', 'other', EXT)).status, 404, '타인 광고 itemKey');
    });

    await t.test('codex 12-16 HIGH: 결과 모르는 초안 실행은 새 멱등키로도 다시 생성하지 않는다(제안 대조 → 1시간 보류)', async () => {
      const p = (await preview(GKEY, 'ads_extend_group')).body.data;
      const old = new Date(Date.now() - 11 * 60_000);
      const stuck = await client.actionReview.create({ data: { ownerId: 'owner', itemKey: GKEY, actionType: 'ads_extend_group', idempotencyKey: uuid(), previewHash: p.previewHash, evidenceHash: 'e',
        preview: { target: { refs: { adAccountId: acc.id, nccAdgroupId: 'grp-1' } } }, baseline: [], createdAt: old, approvedAt: old } });
      await client.adProposal.deleteMany({ where: { kind: 'extend_group' } });
      const n = calls.createProposal.length;
      const held = await post({ itemKey: GKEY, actionType: 'ads_extend_group', previewHash: p.previewHash, idempotencyKey: uuid(), confirm: true });
      assert.deepEqual([held.status, held.body.error.code], [409, 'action_uncertain']);
      assert.equal((await client.actionReview.findUnique({ where: { id: stuck.id } })).status, 'uncertain');
      assert.equal(calls.createProposal.length, n, '유료 생성 0');
      const made = await client.adProposal.create({ data: { ownerId: 'owner', adAccountId: acc.id, kind: 'extend_group', targetAdgroupId: 'grp-1', status: 'pending_review', payload: { groups: [] } } });
      const ok = await post({ itemKey: GKEY, actionType: 'ads_extend_group', previewHash: p.previewHash, idempotencyKey: uuid(), confirm: true });
      assert.equal(ok.status, 201);
      const settled = await client.actionReview.findUnique({ where: { id: stuck.id } });
      assert.deepEqual([settled.status, settled.resultRef], ['executed', { proposalId: made.id }], '이미 만들어진 제안으로 확정');
    });

    await t.test('codex 12-16 MED: 씨앗 전체가 해시에 들어간다(표시는 300자로 잘려도)', async () => {
      // 표시 문자열(앞 300자)을 넘길 만큼 긴 키워드를 넣고, 표시 밖에 있는 키워드만 바꾼다 — 표시는 같아도 해시는 달라야 한다
      for (let i = 0; i < 20; i++)
        await client.adKeyword.create({ data: { ownerId: 'owner', adAccountId: acc.id, naverId: `kw-long-${i}`, parentNaverId: 'grp-1', name: `L${i}`, keyword: `전세계약전확인해야할긴키워드번호${String(i).padStart(2, '0')}` } });
      const shown = (p) => p.changes.find((c) => c.label === '씨앗 키워드').proposed;
      const p1 = (await preview(GKEY, 'ads_extend_group')).body.data;
      const hidden = (await client.adKeyword.findMany({ where: { parentNaverId: 'grp-1', naverId: { startsWith: 'kw-long-' } } })).find((k) => !shown(p1).includes(k.keyword));
      assert.ok(hidden, '표시 300자 밖에 있는 키워드가 있어야 한다');
      await client.adKeyword.update({ where: { id: hidden.id }, data: { keyword: `${hidden.keyword}변경` } });
      const p2 = (await preview(GKEY, 'ads_extend_group')).body.data;
      assert.equal(shown(p2), shown(p1), '표시 문자열은 같다');
      assert.notEqual(p2.previewHash, p1.previewHash, '실행에 쓰는 씨앗이 바뀌었으니 해시도 바뀐다');
    });
  } finally {
    if (pricing === undefined) delete process.env.SEO_VERIFIED_PRICING_JSON; else process.env.SEO_VERIFIED_PRICING_JSON = pricing;
    delete process.env.ADS_EXECUTION_ENABLED;
    await env.close();
  }
});
