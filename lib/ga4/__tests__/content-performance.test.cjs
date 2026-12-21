/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require */
// 성과 분석 표: 발행 기록의 외부 주소가 URL이 아니어도(카페 주소 이름만 저장된 옛 기록) 화면 전체가 500이 되지 않아야 한다(12-21 운영 결함).
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const slots = urls => urls.map((u, i) => ({ id: `c${i}`, topic: `t${i}`, channel: 'naver_cafe', createdAt: new Date('2026-12-10T00:00:00Z'),
  scheduleSlots: u === null ? [] : [{ publishedAt: new Date('2026-12-11T00:00:00Z'), externalUrl: u, targetName: null }] }));
let rows = [];
require.cache[require.resolve('../../prisma.ts')] = { exports: { prisma: { content: { findMany: async () => rows } } } };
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
  assert.equal(r.data[0].external_url, 'bmicns');
});

test('연결된 GA4 호스트가 아니면 경로를 잡지 않는다', async () => {
  rows = slots(['https://other.example/post/1']);
  const r = await contentPerformance('o', 30, scope);
  assert.equal(r.data[0].page_path, null);
});
