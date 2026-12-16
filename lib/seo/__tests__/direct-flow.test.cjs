/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, Response */
// SEO 직접 확인 결합(설계서 §4.1·§7): 병합(직접 우선·충돌 기록), 부분 체크포인트 재사용(같은 URL 재요청 없음), 마감 시 deadline,
// 예약(scheduleDirectCheck)·합성(synthesize v2)·실행(executeDirectCheck) — DB 는 가짜 트랜잭션, 대상 사이트는 가짜 fetch.
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { site, html, hang, deps } = require('./direct-fixtures.cjs');

// ── 가짜 DB(소유자 잠금은 통과, 쓰기는 기록) ──
let audit, tasks, created, auditUpdates, taskUpdates;
const tx = {
  seoAudit: {
    findFirst: async () => audit,
    update: async ({ data }) => { auditUpdates.push(data); Object.assign(audit, data); return audit; },
  },
  seoTask: {
    findMany: async ({ where }) => tasks.filter((t) => !where.operation?.in || where.operation.in.includes(t.operation)),
    findFirst: async ({ where }) => { const t = tasks.find((x) => x.id === where.id); return t && { ...t, audit: { frozenConfig: {} } }; },
    createMany: async ({ data }) => { created.push(...data); return { count: data.length }; },
    updateMany: async ({ where, data }) => {
      const t = tasks.find((x) => x.id === where.id && x.claimVersion === where.claimVersion && (!where.status || x.status === where.status));
      if (!t) return { count: 0 };
      taskUpdates.push(data);
      Object.assign(t, { ...data, claimVersion: data.claimVersion?.increment ? t.claimVersion + 1 : t.claimVersion });
      return { count: 1 };
    },
  },
};
const prisma = { $transaction: async (fn) => fn(tx) };
require.cache[require.resolve('../../prisma.ts')] = { exports: { prisma } };
require.cache[require.resolve('../../visibility/queries.ts')] = { exports: { lockOwner: async () => 'pro' } };
require.cache[require.resolve('../../auth.ts')] = { exports: {} };

const { collectDirect } = require('../direct/collect.ts');
const { judgeDirect } = require('../direct/judge.ts');
const { mergeChecks } = require('../direct/merge.ts');
const { technicalChecks } = require('../checks.ts');
const { technicalScore } = require('../score.ts');
const { scheduleDirectCheck } = require('../direct/schedule.ts');
const { synthesize } = require('../synthesize.ts');
const { executeDirectCheck, MAX_RUNS } = require('../direct/run.ts');

const H = 'site.example', P = `https://${H}/p`;
const page = (url, checks = {}) => ({ url, status: 200, title: 'Example title here', description: 'd'.repeat(80), canonical: url, h1: ['x'], checks });
function reset() { created = []; auditUpdates = []; taskUpdates = []; }

test('병합: 공급자 noindex 와 직접 pass 가 충돌하면 직접값 우선 + conflict + 두 관측 기록', async () => {
  const s = site({ [P]: () => html('<h1>a</h1>') });
  const cp = await collectDirect({ host: H, urls: [P] }, null, deps(s));
  const provider = technicalChecks([page(P, { noindex: true })]);
  assert.equal(provider.checks.find((c) => c.key === 'indexability').status, 'fail');
  const merged = mergeChecks(provider, judgeDirect(cp, { targets: [P], final: true, providerPages: [page(P)] }), '2026-12-16T00:00:00.000Z');
  const idx = merged.checks.find((c) => c.key === 'indexability');
  assert.deepEqual([idx.status, idx.source, idx.conflict], ['pass', 'direct', true]);
  assert.deepEqual(idx.observations.map((o) => [o.source, o.status]), [['direct', 'pass'], ['provider', 'fail']]);
  assert.equal(merged.coefficients.indexability, 1);
  // 직접값이 unknown 이고 공급자값이 판정 가능하면 공급자값(source provider)
  const blank = mergeChecks(provider, judgeDirect(null, { targets: [P], final: true, providerPages: [] }), null);
  const fallback = blank.checks.find((c) => c.key === 'indexability');
  assert.deepEqual([fallback.status, fallback.source, fallback.conflict], ['fail', 'provider', false]);
  // 직접 확인이 없는 과거 진단: 출처만 붙고 판정은 그대로
  assert.ok(mergeChecks(provider, null, null).checks.every((c) => c.source === 'provider' && !c.observations));
});

test('structured_data: 공급자 microdata 없음은 더 이상 not_applicable 이 아니다(checks.ts F2 수정)', () => {
  const r = technicalChecks([page(P, { has_micromarkup: false })]);
  assert.equal(r.checks.find((c) => c.key === 'structured_data').status, 'unknown');
  const bad = technicalChecks([page(P, { has_micromarkup: true, has_micromarkup_errors: true })]);
  assert.equal(bad.checks.find((c) => c.key === 'structured_data').status, 'fail');
});

test('부분 체크포인트: 시간 예산을 넘기면 done=false, 다음 실행은 확인된 URL 을 다시 요청하지 않고 남은 것만', async () => {
  let slow = true;
  const routes = {
    [P]: () => html('<a href="/a">a</a><a href="/b">b</a>'),
    [`https://${H}/a`]: () => html('a'),
    [`https://${H}/b`]: (init) => (slow ? hang(init) : html('b')),
  };
  const first = site(routes);
  const cp1 = await collectDirect({ host: H, urls: [P] }, null, deps(first, { budgetMs: 300 }));
  assert.equal(cp1.done, false);
  assert.equal(cp1.links.find((l) => l.url.endsWith('/b')).checked, false, '마감으로 끊긴 요청은 실패로 기록하지 않는다');
  const mid = judgeDirect(cp1, { targets: [P], final: true, providerPages: [] }).find((j) => j.key === 'internal_links');
  assert.deepEqual([mid.status, mid.observation.reason], ['unknown', 'deadline'], '진단이 끝났는데 남은 항목은 deadline');
  slow = false;
  const second = site(routes);
  const cp2 = await collectDirect({ host: H, urls: [P] }, cp1, deps(second));
  assert.deepEqual(second.calls, [`https://${H}/b`], '남은 링크만 요청');
  assert.equal(cp2.done, true); assert.equal(cp2.runs, 2);
  assert.equal(judgeDirect(cp2, { targets: [P], final: true, providerPages: [] }).find((j) => j.key === 'internal_links').status, 'pass');
});

test('점수 v2: 계산식은 그대로, 버전만 v2', () => {
  const r = technicalScore([{ key: 'a', weight: 60, status: 'pass' }, { key: 'b', weight: 40, status: 'unknown' }]);
  assert.deepEqual(r, { technicalScore: 100, coverage: 0.6, scoreVersion: 'v2' });
});

test('예약: onpage 가 끝나면 체크포인트 URL 로 seo_direct(무료) 1개, 과거 진단·onpage 진행 중이면 예약하지 않음', async () => {
  const base = { host: H, market: 'ko-KR', scope: 'technical', paths: ['/x'] };
  reset();
  audit = { runKey: 'run', frozenConfig: { ...base } };
  tasks = [{ operation: 'onpage_instant', status: 'completed', resultCheckpoint: { pages: [page(P), page('https://evil.example/z')] } }];
  await scheduleDirectCheck('owner', 'audit');
  assert.equal(created.length, 0, 'directCheck 표시가 없는 과거 진단은 새 작업을 얻지 않는다');
  audit.frozenConfig = { ...base, directCheck: 'waiting' };
  tasks[0].status = 'submitted';
  await scheduleDirectCheck('owner', 'audit');
  assert.equal(created.length, 0, 'onpage 진행 중');
  tasks[0].status = 'completed';
  await scheduleDirectCheck('owner', 'audit');
  assert.equal(created.length, 1);
  assert.deepEqual([created[0].operation, created[0].status, created[0].reservedKrw, created[0].itemKey], ['seo_direct', 'pending', 0, '-']);
  assert.deepEqual(created[0].frozenInput.urls, [P], '다른 호스트 주소는 대상이 아니다');
  assert.equal(audit.frozenConfig.directCheck, 'scheduled');
  reset();
  audit.frozenConfig = { ...base, directCheck: 'waiting' };
  tasks = [{ operation: 'onpage_instant', status: 'failed', resultCheckpoint: null }];
  await scheduleDirectCheck('owner', 'audit');
  assert.deepEqual(created[0].frozenInput.urls, [`https://${H}/x`], 'onpage 실패여도 진단 경로로 예약');
});

test('합성: 직접 체크포인트를 judge → merge 해 v2 로 저장, 직접 확인 대기 중이면 진단은 pending', async () => {
  const s = site({ [P]: () => html('<h1>a</h1><h2>b</h2><script type="application/ld+json">{"@type":"Thing"}</script>'),
    [`http://${H}/p`]: () => new Response(null, { status: 301, headers: { location: P } }) });
  const cp = await collectDirect({ host: H, urls: [P] }, null, deps(s));
  reset();
  audit = { completedAt: null, frozenConfig: { host: H, market: 'ko-KR', scope: 'technical', engines: ['google'], autoRankings: false, directCheck: 'waiting' } };
  tasks = [{ operation: 'onpage_instant', status: 'completed', costKrw: 5, failReason: null, frozenInput: {}, resultCheckpoint: { observedAt: '2026-12-16T00:00:00.000Z', pages: [page(P)] } }];
  await synthesize('owner', 'audit');
  assert.equal(auditUpdates.at(-1).status, 'pending', '직접 확인 예약 전에는 끝내지 않는다');
  audit.frozenConfig.directCheck = 'scheduled';
  tasks.push({ operation: 'seo_direct', status: 'completed', costKrw: 0, failReason: null, frozenInput: { host: H, urls: [P] }, resultCheckpoint: cp });
  await synthesize('owner', 'audit');
  const saved = auditUpdates.at(-1);
  assert.equal(saved.status, 'completed');
  assert.equal(saved.scoreVersion, 'v2');
  const byKey = Object.fromEntries(saved.checks.map((c) => [c.key, c]));
  for (const key of ['robots_allowed', 'https_redirect', 'indexability', 'heading_structure', 'structured_data'])
    assert.deepEqual([byKey[key].status, byKey[key].source], ['pass', 'direct'], key);
  assert.equal(byKey.internal_links.status, 'not_applicable');
  assert.equal(byKey.title_present.source, 'provider');
  assert.ok(saved.coverage >= 0.9, `판정률 ${saved.coverage}`);
  // 직접 작업이 남은 채 실패로 끝났으면 남은 항목은 deadline
  tasks[1] = { ...tasks[1], status: 'failed', resultCheckpoint: null };
  await synthesize('owner', 'audit');
  const failed = Object.fromEntries(auditUpdates.at(-1).checks.map((c) => [c.key, c]));
  assert.equal(failed.https_redirect.status, 'unknown');
  assert.equal(failed.https_redirect.observations[0].reason, 'deadline');
});

test('실행: 시간 안에 못 끝내면 체크포인트를 남기고 대기로, 끝나면 완료. MAX_RUNS 를 넘기면 부분', async () => {
  const lease = () => new Date(Date.now() + 60_000);
  const task = { id: 't1', ownerId: 'owner', auditId: 'audit', operation: 'seo_direct', status: 'claimed', claimVersion: 1, leaseUntil: lease(), vendorTaskId: null, resultCheckpoint: null };
  tasks = [task];
  reset();
  let slow = true;
  const s = site({ [P]: () => html('<a href="/a">a</a>'), [`https://${H}/a`]: (init) => (slow ? hang(init) : html('a')) });
  await executeDirectCheck({ ...task }, { host: H, market: 'ko-KR', urls: [P] }, deps(s, { budgetMs: 300 }));
  assert.equal(task.status, 'pending');
  assert.equal(task.resultCheckpoint.done, false);
  assert.equal(task.claimVersion, 2, '대기로 돌릴 때 점유 버전을 올려 낡은 작업자를 막는다');
  slow = false;
  Object.assign(task, { status: 'claimed', leaseUntil: lease() });
  const before = s.calls.length;
  await executeDirectCheck({ ...task }, { host: H, market: 'ko-KR', urls: [P] }, deps(s));
  assert.equal(task.status, 'completed');
  assert.deepEqual(s.calls.slice(before), [`https://${H}/a`], '이어서 남은 링크만');
  // 계속 못 끝내면 MAX_RUNS 에서 부분으로 끝낸다
  slow = true;
  Object.assign(task, { status: 'claimed', leaseUntil: lease(), resultCheckpoint: { ...task.resultCheckpoint, runs: MAX_RUNS - 1, done: false, links: [{ url: `https://${H}/a`, httpStatus: null, reason: null, checked: false }] } });
  await executeDirectCheck({ ...task }, { host: H, market: 'ko-KR', urls: [P] }, deps(s, { budgetMs: 200 }));
  assert.equal(task.status, 'partial');
});
