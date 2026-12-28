/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, Request */
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const db = {};
require.cache[require.resolve('../../prisma.ts')] = { exports: { prisma: db } };
require.cache[require.resolve('../../audit/logger.ts')] = { exports: { logAudit: async () => {} } };
require.cache[require.resolve('../../auth.ts')] = { exports: { requireSession: async () => ({user:{id:'owner'}}) } };
const { listActivities, deleteActivity } = require('../activities.ts');
const { POST } = require('../../../app/api/analytics/activities/route.ts');
test('발행과 수동 활동은 소유자로 제한하고 같은 URL을 중복으로 표시한다', async () => {
  db.scheduleSlot = { findMany: async args => {
    assert.equal(args.where.ownerId, 'owner');
    if (args.where.publishedAt === null) return [];
    return [{id:'published',channel:'naver_cafe',publishedAt:new Date('2026-12-02T00:00:00Z'),externalUrl:'https://example.com/',targetName:'cafe',content:null},
      {id:'text',channel:'naver_cafe',publishedAt:new Date('2026-12-02T00:00:00Z'),externalUrl:'카페 이름',targetName:null,content:null}];
  } };
  db.marketingExternalActivity = { findMany: async args => {
    assert.equal(args.where.ownerId,'owner');
    return [{id:'manual',title:'활동',kind:'blog',url:'https://example.com/',activityDate:new Date('2026-12-02T00:00:00Z')}];
  }, deleteMany: async args => { assert.equal(args.where.ownerId,'owner'); return {count:0}; } };
  const data = await listActivities('owner',{current:{from:'2026-12-01',to:'2026-12-03'}});
  assert.equal(data.items.find(x => x.id === 'published').possible_duplicate,true);
  assert.equal(data.items.find(x => x.id === 'manual').possible_duplicate,true);
  assert.equal(data.items.find(x => x.id === 'text').url,null);
  await assert.rejects(deleteActivity('owner','published'), e => e.status === 404);
  await assert.rejects(deleteActivity('owner','other-user-id'), e => e.status === 404);
});
test('활동 API는 잘못된 JSON과 미래 날짜를 400으로 거부한다', async () => {
  const request = body => new Request('http://localhost/api/analytics/activities', {
    method:'POST', headers:{origin:'http://localhost','content-type':'application/json'}, body,
  });
  const invalid = await POST(request('{'));
  assert.equal(invalid.status,400);
  const future = await POST(request(JSON.stringify({title:'활동',url:'https://example.com',kind:'blog',activity_date:'9999-01-01'})));
  assert.equal(future.status,400);
  assert.match((await future.json()).error.message, /[가-힣]/);
});
