/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, __dirname, process, Buffer */
require('./register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');
const packageDir = process.env.PGLITE_SOCKET_PACKAGE;

test('isolated PostgreSQL: overview, citations and costs', { skip: !packageDir && 'Set PGLITE_SOCKET_PACKAGE for isolated PostgreSQL' }, async t => {
  const runtime = createRequire(path.join(packageDir, 'package.json'));
  const { PGlite } = runtime('@electric-sql/pglite');
  const { PGLiteSocketServer } = runtime('@electric-sql/pglite-socket');
  const { PrismaClient } = require('@prisma/client');
  const root = path.resolve(__dirname, '../../..');
  const db = await PGlite.create();
  let server, client;
  try {
    const ddl = execFileSync(path.join(root, 'node_modules/.bin/prisma'), ['migrate', 'diff', '--from-empty', '--to-schema-datamodel', path.join(root, 'prisma/schema.prisma'), '--script'], { encoding: 'utf8' })
      .replace(/CREATE EXTENSION[^;]*;/g, '').replace(/vector\(1536\)/g, 'TEXT');
    await db.exec(ddl);
    server = new PGLiteSocketServer({ db, port: 0, host: '127.0.0.1' });
    await server.start();
    const connection = server.getServerConn();
    const address = connection.startsWith('postgres') ? connection : `postgresql://postgres:postgres@${connection}/postgres`;
    client = new PrismaClient({ datasources: { db: { url: address + (address.includes('?') ? '&' : '?') + 'connection_limit=1&sslmode=disable' } } });
    require.cache[require.resolve('../../prisma.ts')] = { exports: { prisma: client } };
    require.cache[require.resolve('../../auth.ts')] = { exports: { requireSession: async () => null } };
    const { visibilityOverview } = require('../overview.ts');
    const { citationList } = require('../citation-list.ts');
    const { engineCosts } = require('../capture-cost.ts');
    const { jsonError } = require('../http.ts');
    const owner = await client.user.create({ data: { email: 'overview-owner@example.test', passwordHash: 'x' } });
    const foreign = await client.user.create({ data: { email: 'overview-foreign@example.test', passwordHash: 'x' } });
    const domain = await client.domain.create({ data: { ownerId: owner.id, url: 'old.example' } });
    const moved = await client.domain.create({ data: { ownerId: owner.id, url: 'new.example' } });
    const query = (ownerId, text, extra = {}) => client.visibilityQuery.create({ data: { ownerId, query: text, engines: ['chatgpt'], brandAliases: [], competitorAliases: [], ...extra } });
    const q1 = await query(owner.id, '서비스 추천', { domainId: moved.id });
    const q2 = await query(owner.id, '과거 질문', { domainId: domain.id, active: false });
    const q3 = await query(foreign.id, 'foreign');
    const mention = (subject, label, mentioned, resolvable = true) => ({ subject, label, mentioned, cited: false, resolvable });
    const snapshot = (q, at, extra = {}, mentions = []) => client.visibilitySnapshot.create({ data: {
      queryId: q.id, engine: 'chatgpt', capturedAt: new Date(at), status: 'ok', ...extra, mentions: { create: mentions },
    } });
    const config = { market: 'ko-KR', domainId: domain.id, domain: 'old.example' };
    const citations = [1, 2, 3].map(position => ({ url: `https://old.example/${position}`, position }));
    await snapshot(q1, '2025-01-01T14:59:59.999Z', { captureConfig: config }, [mention('brand', 'b', true)]);
    await snapshot(q1, '2025-01-01T15:00:00.000Z', { captureConfig: config, citations }, [mention('brand', 'b', true), mention('competitor', 'A', true), mention('competitor', 'B', false, false)]);
    await snapshot(q2, '2025-01-02T14:59:59.999Z', {}, [mention('brand', 'b', false), mention('competitor', 'A', false)]);
    await snapshot(q2, '2025-01-02T03:00:00Z', { status: 'failed' });
    await snapshot(q2, '2025-01-02T04:00:00Z', { status: 'pending' });
    await snapshot(q2, '2025-01-02T05:00:00Z', { status: 'no_result' });
    await snapshot(q2, '2025-01-02T06:00:00Z', { failReason: 'branded_query' });
    await snapshot(q2, '2025-01-02T07:00:00Z');
    await snapshot(q1, '2025-01-02T15:00:00.000Z', { captureConfig: config }, [mention('brand', 'b', true)]);
    await snapshot(q3, '2025-01-02T00:00:00Z', { citations: [{ url: 'https://foreign.example/', position: 1 }] }, [mention('brand', 'b', true)]);
    const scope = { market: 'ko-KR', from: '2025-01-02', to: '2025-01-02', domainId: domain.id };
    await t.test('KST boundaries, historical scope, inactive questions and counts are independent of session timezone', async () => {
      await client.$executeRawUnsafe("SET TIME ZONE 'UTC'");
      const overview = await visibilityOverview(owner.id, scope);
      await client.$executeRawUnsafe("SET TIME ZONE 'Asia/Seoul'");
      assert.deepEqual(await visibilityOverview(owner.id, scope), overview);
      assert.equal(overview.questions.length, 2);
      assert.equal(overview.questions.find(q => q.id === q2.id).current, false);
      assert.equal(overview.trend[0].date, '2025-01-02');
      assert.equal(overview.afterRange.attempts, 1);
      for (const row of [...overview.groups, ...overview.engines, ...overview.questions.map(q => q.totals)]) {
        assert.equal(row.attempts, row.mentionValid + row.brandExcluded + row.unresolved + row.noResult + row.failed + row.pending);
      }
      assert.equal(overview.groups.reduce((n, g) => n + g.attempts, 0), 7);
      assert.equal(overview.sources.own[0].ownCount, 3);
      assert.deepEqual(overview.competitors.map(c => [c.label, c.validSamples, c.questionCount, c.mentionRate]), [['A', 2, 2, 0.5], ['B', 0, 0, null]]);
    });
    await t.test('owner isolation without domainId: other owner questions, sources and citations never mix; foreign domain is 404', async () => {
      const marketOnly = { market: 'ko-KR', from: '2025-01-02', to: '2025-01-02' };
      const mine = await visibilityOverview(owner.id, marketOnly);
      assert.ok(mine.questions.length > 0);
      assert.equal(mine.questions.some(q => q.id === q3.id), false, '남의 질문이 섞이지 않는다');
      assert.equal(mine.sources.hosts.some(h => h.host === 'foreign.example'), false, '남의 인용 출처가 섞이지 않는다');
      const myCitations = await citationList(owner.id, { ...marketOnly, limit: 100 });
      assert.equal(myCitations.items.some(c => String(c.url).includes('foreign.example')), false, '남의 인용 목록이 섞이지 않는다');
      const theirs = await visibilityOverview(foreign.id, marketOnly);
      assert.deepEqual(theirs.questions.map(q => q.id), [q3.id], '상대도 자기 질문만');
      await assert.rejects(visibilityOverview(foreign.id, scope), e => e.status === 404, '남의 도메인으로 조회하면 404');
      const { listDomains } = require('../domains.ts');
      assert.deepEqual((await listDomains(owner.id, 1, domain.id)).map(d => d.id), [domain.id], '목록 밖 딥링크: 아이디로 한 개 조회');
      assert.deepEqual(await listDomains(foreign.id, 1, domain.id), [], '아이디 조회도 소유자 범위 — 남의 도메인은 빈 목록');
    });
    await t.test('pagination preserves citations within a snapshot and rejects mismatched or old cursors', async () => {
      const all = await citationList(owner.id, { ...scope, limit: 100 });
      let cursor, firstCursor; const ids = [];
      do {
        const page = await citationList(owner.id, { ...scope, limit: 1, cursor });
        ids.push(...page.items.map(item => item.id));
        cursor = page.nextCursor || undefined;
        firstCursor ||= cursor;
      } while (cursor);
      assert.equal(ids.length, 3);
      assert.equal(new Set(ids).size, 3);
      assert.deepEqual(ids, all.items.map(item => item.id));
      await assert.rejects(citationList(owner.id, { ...scope, engine: 'gemini', limit: 1, cursor: firstCursor }), e => jsonError(e).status === 400);
      const old = JSON.parse(Buffer.from(firstCursor, 'base64url').toString()); delete old.filter;
      await assert.rejects(citationList(owner.id, { ...scope, limit: 1, cursor: Buffer.from(JSON.stringify(old)).toString('base64url') }), e => jsonError(e).status === 400);
    });
    await t.test('costs include free results and exclude foreign, failed and old records', async () => {
      const now = Date.now();
      await snapshot(q1, new Date(now - 86400000), { costKrw: 10 });
      await snapshot(q1, new Date(now - 86400000), { status: 'no_result', costKrw: 20 });
      await snapshot(q1, new Date(now - 86400000), { status: 'failed', costKrw: 900 });
      await snapshot(q1, new Date(now - 86400000), { status: 'pending', costKrw: 900 });
      await snapshot(q1, new Date(now - 31 * 86400000), { costKrw: 900 });
      await snapshot(q1, new Date(now - 86400000), { engine: 'naver_ai_briefing', costKrw: 0 });
      await snapshot(q3, new Date(now - 86400000), { costKrw: 900 });
      const costs = await engineCosts(owner.id);
      assert.deepEqual(costs.find(c => c.engine === 'chatgpt'), { engine: 'chatgpt', averageKrw: 15, samples: 2 });
      assert.deepEqual(costs.find(c => c.engine === 'naver_ai_briefing'), { engine: 'naver_ai_briefing', averageKrw: 0, samples: 1 });
      assert.equal(costs.some(c => c.engine === 'gemini'), false);
    });
  } finally {
    await client?.$disconnect();
    await server?.stop();
    await db.close();
  }
});
