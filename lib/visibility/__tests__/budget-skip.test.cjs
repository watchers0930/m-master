/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require */
require('./register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
// 40초 시간 예산으로 시작 못 한 질문은 실패가 아니다 — 실패 횟수·재시도 대기·확인 시각을 건드리지 않아야 다음 실행에서 맨 앞으로 잡힌다.
const rows = Array.from({ length: 4 }, (_, i) => ({ id: String(i), ownerId: 'o', attemptFailures: 0, lastCheckedAt: null, nextAttemptAt: null }));
let clock = 0;
const realNow = Date.now;
const updated = [];
const db = {
  visibilitySnapshot: { updateMany: async () => ({ count: 0 }) },
  visibilityQuery: {
    findMany: async ({ take }) => rows.filter(r => !r.nextAttemptAt || r.nextAttemptAt <= new Date()).sort((a, b) => (a.lastCheckedAt ?? 0) - (b.lastCheckedAt ?? 0)).slice(0, take).map(r => ({ ...r })),
    updateMany: async ({ where, data }) => { updated.push(where.id); Object.assign(rows.find(r => r.id === where.id), data); return { count: 1 }; },
  },
  user: { findMany: async () => [{ id: 'o', plan: 'pro', settings: [], _count: { visibilityQueries: 4 } }] },
};
require.cache[require.resolve('../../prisma.ts')] = { exports: { prisma: db } };
require.cache[require.resolve('../track.ts')] = { exports: { capture: async () => { clock += 41000; return [{ status: 'ok' }]; } } };
const { captureBatch } = require('../cron.ts');
test('time-budget skips leave the question untouched and first in line for the next run', async () => {
  Date.now = () => realNow() + clock;
  try {
    const first = await captureBatch({ limit: 10 });
    assert.equal(first.processed, 1);
    assert.equal(first.skipped, 3);
    assert.deepEqual(updated, ['0']);
    for (const r of rows.slice(1)) {
      assert.equal(r.attemptFailures, 0);
      assert.equal(r.nextAttemptAt, null);
      assert.equal(r.lastCheckedAt, null);
    }
    updated.length = 0;
    await captureBatch({ limit: 10 });
    assert.deepEqual(updated, ['1']);
  } finally {
    Date.now = realNow;
  }
});
