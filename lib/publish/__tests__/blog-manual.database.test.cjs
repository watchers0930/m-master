/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, __dirname, process */
// 대장이 직접 올린 블로그 글 기록(lib/publish/blog-manual.ts): 공용 기록 흐름으로 '게시됨'·일정·감사 기록이 남고,
// 다른 블로그·같은 주소 중복·미승인·남의 콘텐츠·두 번째 기록은 막힌다. 네트워크(카페 파생)는 자격증명이 없어 건너뛴다.
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process'), { createRequire } = require('node:module');
const packageDir = process.env.PGLITE_SOCKET_PACKAGE;

test('manual blog post record: published once, duplicate url (also worker raw url), unapproved, other owners, unknown reuse, slot, concurrency, undo', { skip: !packageDir && 'Set PGLITE_SOCKET_PACKAGE' }, async () => {
  const runtime = createRequire(path.join(packageDir, 'package.json'));
  const { PGlite } = runtime('@electric-sql/pglite'), { PGLiteSocketServer } = runtime('@electric-sql/pglite-socket');
  const { PrismaClient } = require('@prisma/client'), root = path.resolve(__dirname, '../../..');
  const db = await PGlite.create(); let server, client;
  const realFetch = globalThis.fetch; let fetches = 0;
  try {
    const ddl = execFileSync(path.join(root, 'node_modules/.bin/prisma'), ['migrate', 'diff', '--from-empty', '--to-schema-datamodel', path.join(root, 'prisma/schema.prisma'), '--script'], { encoding: 'utf8' })
      .replace(/CREATE EXTENSION[^;]*;/g, '').replace(/vector\(1536\)/g, 'TEXT');
    await db.exec(ddl);
    await db.exec(`INSERT INTO users(id,email,password_hash,updated_at) VALUES ('owner','owner@test','unused',now()),('other','other@test','unused',now())`);
    server = new PGLiteSocketServer({ db, port: 0, host: '127.0.0.1' }); await server.start();
    let address = server.getServerConn(); if (!address.startsWith('postgres')) address = 'postgresql://postgres:postgres@' + address + '/postgres';
    client = new PrismaClient({ datasources: { db: { url: address + (address.includes('?') ? '&' : '?') + 'connection_limit=1&sslmode=disable' } } });
    require.cache[require.resolve('../../prisma.ts')] = { exports: { prisma: client } };
    require.cache[require.resolve('../../auth.ts')] = { exports: { requireSession: async () => ({ user: { id: 'owner' } }) } };
    globalThis.fetch = async () => { fetches++; throw new Error('network must not be called'); };
    const mk = (id, owner, review = 'approved') => client.content.create({ data: { id, ownerId: owner, channel: 'blog', topic: id,
      keywords: [], bodyImageUrls: [], textBody: '## 소제목\n본문', reviewStatus: review, reviewedBy: review === 'approved' ? owner : null } });
    await mk('c1', 'owner'); await mk('c2', 'owner'); await mk('c3', 'owner'); await mk('c4', 'owner', 'pending_review'); await mk('o1', 'other');

    const { recordManualBlogPost, undoManualBlogPost } = require('../blog-manual.ts');
    // c2: 예약 슬롯이 있는 글 — 기록하면 그 슬롯을 소비한다(새 슬롯 추가 없음)
    await client.scheduleSlot.create({ data: { id: 's2', ownerId: 'owner', contentId: 'c2', channel: 'blog', scheduledAt: new Date(Date.now() + 86400000), mode: 'ai_auto' } });
    // c5: 자동 게시 시절 '결과 불명'으로 남은 기록 — 새로 만들지 않고 그 기록을 확인 완료로 바꾼다
    await mk('c5', 'owner');
    await client.publishClaim.create({ data: { id: 'u5', ownerId: 'owner', targetType: 'content', targetId: 'c5', channel: 'blog', destinationKey: 'default',
      trigger: 'worker', token: 'tok-u5', status: 'unknown', errorCode: 'unknown:timeout', leaseUntil: new Date(Date.now() - 60000) } });
    // c6: 자동 게시 작업자가 PostView 원본 주소로 기록한 글(글번호 224500000006)
    await mk('c6', 'owner');
    await client.publishClaim.create({ data: { ownerId: 'owner', targetType: 'content', targetId: 'c6', channel: 'blog', destinationKey: 'default', trigger: 'worker',
      token: 'tok-c6', status: 'sent', externalUrl: 'https://blog.naver.com/PostView.naver?blogId=bmicns&logNo=224500000006', leaseUntil: new Date() } });

    const r = await recordManualBlogPost('owner', 'c1', 'https://m.blog.naver.com/BMICNS/224506950695?referrerCode=0');
    assert.equal(r.url, 'https://blog.naver.com/bmicns/224506950695');
    assert.equal((await client.content.findUnique({ where: { id: 'c1' } })).status, 'published');
    const claims = await client.publishClaim.findMany({ where: { targetId: 'c1' } });
    assert.deepEqual(claims.map(c => [c.status, c.trigger, c.channel, c.externalUrl, c.externalId]),
      [['sent', 'manual', 'blog', 'https://blog.naver.com/bmicns/224506950695', '224506950695']]);
    const slot = await client.scheduleSlot.findFirst({ where: { contentId: 'c1' } });
    assert.equal(slot.status, 'published'); assert.equal(slot.mode, 'manual');
    assert.equal(await client.auditLog.count({ where: { action: 'publish.blog', targetId: 'c1' } }), 1);

    const code = (e, c) => e && e.code === c;
    await assert.rejects(recordManualBlogPost('owner', 'c1', 'https://blog.naver.com/bmicns/224506950696'), e => code(e, 'already_published'), '두 번째 기록');
    await assert.rejects(recordManualBlogPost('owner', 'c3', 'https://blog.naver.com/bmicns/224506950695'), e => code(e, 'url_already_recorded'), '같은 주소 중복');
    await assert.rejects(recordManualBlogPost('owner', 'c3', 'https://blog.naver.com/bmicns/224500000006'), e => code(e, 'url_already_recorded'), '작업자 원본 주소와 글번호 중복');
    await assert.rejects(recordManualBlogPost('owner', 'c3', 'https://evil.com/bmicns/224506950697'), e => code(e, 'invalid_blog_url'));
    await assert.rejects(recordManualBlogPost('owner', 'c4', 'https://blog.naver.com/bmicns/224506950698'), e => code(e, 'not_approved'), '미승인');
    await assert.rejects(recordManualBlogPost('owner', 'o1', 'https://blog.naver.com/bmicns/224506950699'), e => e && e.status === 404, '남의 콘텐츠');
    for (const id of ['c3', 'c4', 'o1']) assert.equal((await client.content.findUnique({ where: { id } })).status, 'draft', id);

    // 예약 슬롯 소비
    await recordManualBlogPost('owner', 'c2', 'https://blog.naver.com/PostView.naver?blogId=bmicns&logNo=224506950700');
    assert.deepEqual((await client.scheduleSlot.findMany({ where: { contentId: 'c2' } })).map(s => [s.id, s.status]), [['s2', 'published']]);

    // 결과 불명 기록 재사용
    await recordManualBlogPost('owner', 'c5', 'https://blog.naver.com/bmicns/224506950705');
    assert.deepEqual((await client.publishClaim.findMany({ where: { targetId: 'c5' } })).map(c => [c.id, c.status, c.trigger]), [['u5', 'sent', 'manual']]);

    // 동시 기록: 같은 주소를 두 콘텐츠에 동시에 → 하나만 성공
    await mk('c7', 'owner'); await mk('c8', 'owner');
    const both = await Promise.allSettled([recordManualBlogPost('owner', 'c7', 'https://blog.naver.com/bmicns/224506950777'),
      recordManualBlogPost('owner', 'c8', 'https://blog.naver.com/bmicns/224506950777')]);
    assert.deepEqual(both.map(b => b.status).sort(), ['fulfilled', 'rejected']);
    assert.equal(await client.publishClaim.count({ where: { externalId: '224506950777', status: 'sent' } }), 1);

    // 기록 취소 → 미게시로 돌아가고 같은 주소를 맞는 글에 다시 기록할 수 있다. 작업자 기록은 취소 대상이 아니다.
    await undoManualBlogPost('owner', 'c1');
    assert.equal((await client.content.findUnique({ where: { id: 'c1' } })).status, 'draft');
    assert.equal((await client.scheduleSlot.findFirst({ where: { contentId: 'c1' } })).status, 'cancelled');
    assert.equal(await client.auditLog.count({ where: { action: 'publish.blog_undo', targetId: 'c1' } }), 1);
    await recordManualBlogPost('owner', 'c3', 'https://blog.naver.com/bmicns/224506950695');
    assert.equal((await client.content.findUnique({ where: { id: 'c3' } })).status, 'published');
    await assert.rejects(undoManualBlogPost('owner', 'c6'), e => code(e, 'not_manual_record'));
    await assert.rejects(undoManualBlogPost('other', 'c3'), e => e && e.status === 404, '남의 콘텐츠 취소');
    assert.equal(fetches, 0, '외부 전송 없음');
  } finally {
    globalThis.fetch = realFetch;
    await client?.$disconnect(); await server?.stop(); await db.close();
  }
});
