/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require */
// 성과 분석 표: 발행 기록의 외부 주소가 URL이 아니어도(카페 주소 이름만 저장된 옛 기록) 화면 전체가 500이 되지 않아야 한다(12-21 운영 결함).
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const slots = urls => urls.map((u, i) => ({ id: `c${i}`, topic: `t${i}`, channel: 'naver_cafe', createdAt: new Date('2026-12-10T00:00:00Z'),
  scheduleSlots: u === null ? [] : [{ publishedAt: new Date('2026-12-11T00:00:00Z'), externalUrl: u, targetName: null }] }));
let rows = [];
let linkedRows = null; // null이면 rows에서 '주소가 있는 최신 발행'을 만든다(Prisma externalUrl not null = 빈 문자열 포함)
require.cache[require.resolve('../../prisma.ts')] = { exports: { prisma: {
  content: { findMany: async () => rows.map(c => ({ ...c, scheduleSlots: c.scheduleSlots.slice(0, 1) })) },
  scheduleSlot: { findMany: async args => { assert.equal(args.where.status, 'published'); assert.deepEqual(args.distinct, ['contentId']);
    return linkedRows ?? rows.flatMap(c => c.scheduleSlots.filter(x => x.externalUrl !== null).slice(0, 1).map(x => ({ contentId: c.id, ...x }))); } },
} } };
require.cache[require.resolve('../visitors.ts')] = { exports: { fetchMultiplePathMetrics: async () => null, fetchMultiplePathSessionsByNaver: async () => null } };
let asked = [];
require.cache[require.resolve('../api.ts')] = { exports: { scopedBlock: async (_s, q) => { asked.push(q); return { state: 'ok', data: { '/post/1': { sessions: 5 } } }; } } };
const { contentPerformance } = require('../content-performance.ts');
const scope = { ok: true, scope: { host: 'vestra.ai.kr' } };

test('URL이 아닌 외부 주소는 경로 없음으로 두고 나머지 행은 그대로 계산한다', async () => {
  rows = slots(['bmicns', 'https://vestra.ai.kr/post/1?x=1', 'mailto:a@b.c', '', null, 'https://cafe.naver.com/bmicns/26']);
  const r = await contentPerformance('o', 30, scope);
  assert.deepEqual(r.data.map(x => x.page_path), [null, '/post/1', null, null, null, null]);
  assert.deepEqual(r.data[1].metrics, { sessions: 5 });
  assert.equal(r.data[0].external_url, null, 'URL이 아닌 옛 기록(게시판 이름)은 링크로 내보내지 않는다');
});

test('연결된 GA4 호스트가 아니면 경로를 잡지 않는다', async () => {
  rows = slots(['https://other.example/post/1']);
  const r = await contentPerformance('o', 30, scope);
  assert.equal(r.data[0].page_path, null);
});

test('최신 발행에 주소가 없어도 예전 발행의 주소로 지표를 잇는다(코덱스 MED)', async () => {
  rows = [{ id: 'c0', topic: 't', channel: 'blog', createdAt: new Date('2026-12-10T00:00:00Z'), scheduleSlots: [
    { publishedAt: new Date('2026-12-20T00:00:00Z'), externalUrl: null, targetName: null },
    { publishedAt: new Date('2026-12-11T00:00:00Z'), externalUrl: 'https://vestra.ai.kr/post/1', targetName: null }] }];
  const r = await contentPerformance('o', 30, scope);
  assert.equal(r.data[0].page_path, '/post/1');
  assert.deepEqual(r.data[0].metrics, { sessions: 5 });
});

test('저장된 위험 주소(javascript: 등)는 링크 값으로 내보내지 않는다(코덱스 MED)', async () => {
  rows = slots(['javascript:alert(1)', 'https://blog.naver.com/bmicns/1']);
  const r = await contentPerformance('o', 30, scope);
  assert.equal(r.data[0].external_url, null);
  assert.equal(r.data[1].external_url, 'https://blog.naver.com/bmicns/1');
});
