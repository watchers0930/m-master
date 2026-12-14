/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, __dirname, process */
// 예약 게시 크론의 자동 파생 글 고르기(lib/pipeline/schedule-publish.ts, 실제 SQL): 원본 블로그가 게시 전인 카페 글은 고르지 않는다.
// 막힌 카페 글 20개가 앞자리를 차지해도 뒤의 게시 가능한 글이 나간다(12-14 독립 검토 MED — 영구 정체·차단 감사 기록 누적 방지).
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process'), { createRequire } = require('node:module');
const packageDir = process.env.PGLITE_SOCKET_PACKAGE;

test('auto children: cafe with unpublished blog parent is skipped, no starvation behind 20 blocked rows', { skip: !packageDir && 'Set PGLITE_SOCKET_PACKAGE' }, async () => {
  const runtime = createRequire(path.join(packageDir, 'package.json'));
  const { PGlite } = runtime('@electric-sql/pglite'), { PGLiteSocketServer } = runtime('@electric-sql/pglite-socket');
  const { PrismaClient } = require('@prisma/client'), root = path.resolve(__dirname, '../../..');
  const db = await PGlite.create(); let server, client;
  try {
    const ddl = execFileSync(path.join(root, 'node_modules/.bin/prisma'), ['migrate', 'diff', '--from-empty', '--to-schema-datamodel', path.join(root, 'prisma/schema.prisma'), '--script'], { encoding: 'utf8' })
      .replace(/CREATE EXTENSION[^;]*;/g, '').replace(/vector\(1536\)/g, 'TEXT');
    await db.exec(ddl);
    await db.exec(`INSERT INTO users(id,email,password_hash,updated_at) VALUES ('owner','owner@test','unused',now()),('other','other@test','unused',now())`);
    server = new PGLiteSocketServer({ db, port: 0, host: '127.0.0.1' }); await server.start();
    let address = server.getServerConn(); if (!address.startsWith('postgres')) address = 'postgresql://postgres:postgres@' + address + '/postgres';
    client = new PrismaClient({ datasources: { db: { url: address + (address.includes('?') ? '&' : '?') + 'connection_limit=1&sslmode=disable' } } });
    require.cache[require.resolve('../../prisma.ts')] = { exports: { prisma: client } };
    require.cache[require.resolve('../owners.ts')] = { exports: { pipelineOwners: async function* () { yield { ownerId: 'owner' }; } } };
    require.cache[require.resolve('../../publish/claims.ts')] = { exports: { expireClaims: async () => {} } };
    const sent = [];
    require.cache[require.resolve('../../publish/service.ts')] = { exports: { publishContentNow: async ({ contentId }) => { sent.push(contentId); },
      publishIdeaJob: async () => {} } };
    const mk = (id, data) => client.content.create({ data: { id, ownerId: 'owner', topic: id, keywords: [], bodyImageUrls: [], textBody: '본문', ...data } });
    const old = i => new Date(Date.UTC(2026, 0, 1, 0, i));
    await mk('blog_draft', { channel: 'blog', status: 'draft' });
    await mk('blog_pub', { channel: 'blog', status: 'published' });
    // 막힌 카페 글 20개 — 가장 오래 전에 승인돼 예전 쿼리라면 앞 20자리를 다 차지했다
    for (let i = 0; i < 20; i++) await mk(`blocked${i}`, { channel: 'naver_cafe', origin: 'auto', reviewStatus: 'approved', reviewedAt: old(i), parentContentId: 'blog_draft' });
    await mk('cafe_ok', { channel: 'naver_cafe', origin: 'auto', reviewStatus: 'approved', reviewedAt: old(30), parentContentId: 'blog_pub' });
    await mk('fb_ok', { channel: 'facebook', origin: 'auto', reviewStatus: 'approved', reviewedAt: old(31), parentContentId: 'blog_draft' });
    await mk('cafe_pending', { channel: 'naver_cafe', origin: 'auto', reviewStatus: 'pending_review', reviewedAt: old(0), parentContentId: 'blog_pub' });
    await client.content.create({ data: { id: 'other_cafe', ownerId: 'other', topic: 'x', keywords: [], bodyImageUrls: [], channel: 'naver_cafe', origin: 'auto',
      reviewStatus: 'approved', reviewedAt: old(0), parentContentId: 'blog_pub' } });

    const { publishScheduledContent } = require('../schedule-publish.ts');
    await publishScheduledContent(Date.now() + 120000);
    // 페이스북(원본 미게시여도 이 규칙 밖)과 원본 게시된 카페 글이 나가고, 막힌 글·미승인·남의 글은 고르지 않는다
    assert.deepEqual(sent.sort(), ['cafe_ok', 'fb_ok']);
  } finally {
    await client?.$disconnect(); await server?.stop(); await db.close();
  }
});
