/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require */
// 6-5 정기 재진단: 켠 소유자만, 주기 지난 도메인만, 직전 전체·키워드 진단 설정으로(고른 키워드 id 제외) 시작하고,
// 예약 표시(trigger=schedule) 진단만 유료 제출을 이어 간다. 사용자 진단은 건드리지 않는다.
require("../../visibility/__tests__/register.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");

const DAY = 864e5;
const NOW = new Date("2026-12-20T03:00:00Z");
let settings, domains, audits, runCalls, processCalls, refuse;

require.cache[require.resolve("../../prisma.ts")] = {
  exports: {
    prisma: {
      setting: {
        findMany: async ({ where }) => settings.filter((s) => where.seoReauditDays.in.includes(s.seoReauditDays)),
      },
      domain: { findMany: async ({ where }) => domains.filter((d) => d.ownerId === where.ownerId) },
      seoAudit: {
        count: async ({ where }) => audits.filter((a) => a.domainId === where.domainId && a.status === where.status).length,
        findFirst: async ({ where }) => audits.filter((a) => a.domainId === where.domainId && where.scope.in.includes(a.scope))
          .sort((x, y) => y.createdAt - x.createdAt)[0] ?? null,
        findMany: async ({ where }) => audits.filter((a) => a.status === where.status && a.frozenConfig?.[where.frozenConfig.path[0]] === where.frozenConfig.equals)
          .map((a) => ({ id: a.id, domain: { ownerId: a.ownerId } })),
        update: async () => ({}),
        findUnique: async ({ where }) => audits.find((a) => a.id === where.id) ?? null,
      },
    },
  },
};
require.cache[require.resolve("../audit.ts")] = {
  exports: {
    runAudit: async (ownerId, input, scope) => {
      runCalls.push({ ownerId, input, scope });
      if (refuse === input.domainId) throw Object.assign(new Error("limit"), { status: 429 });
      return { data: { id: `new-${input.domainId}` }, reused: false };
    },
    processAudit: async (ownerId, id, options) => {
      processCalls.push({ ownerId, id, options });
      const a = audits.find((x) => x.id === id);
      if (a && processCalls.filter((c) => c.id === id).length >= 2) a.status = "completed"; // 두 번 돌면 끝난다고 가정
    },
  },
};
const { runScheduledReaudits, reauditInput } = require("../reaudit.ts");

function seed() {
  settings = [{ ownerId: "on", seoReauditDays: 7 }, { ownerId: "off", seoReauditDays: null }];
  domains = [{ id: "due", ownerId: "on" }, { id: "fresh", ownerId: "on" }, { id: "busy", ownerId: "on" }, { id: "never", ownerId: "on" }, { id: "offdom", ownerId: "off" }];
  const tmpl = { mode: "instant", engines: ["google", "naver"], keywords: ["전세사기확인"], keywordIds: ["k1"], autoRankings: true, host: "x" };
  audits = [
    { id: "a-due", domainId: "due", ownerId: "on", scope: "full", status: "completed", createdAt: new Date(NOW - 8 * DAY), frozenConfig: tmpl },
    { id: "a-rank", domainId: "due", ownerId: "on", scope: "ranking", status: "completed", createdAt: new Date(NOW - 1 * DAY), frozenConfig: {} },
    { id: "a-fresh", domainId: "fresh", ownerId: "on", scope: "research", status: "completed", createdAt: new Date(NOW - 2 * DAY), frozenConfig: tmpl },
    { id: "a-busy", domainId: "busy", ownerId: "on", scope: "full", status: "pending", createdAt: new Date(NOW - 20 * DAY), frozenConfig: tmpl },
    { id: "a-off", domainId: "offdom", ownerId: "off", scope: "full", status: "completed", createdAt: new Date(NOW - 90 * DAY), frozenConfig: tmpl },
    { id: "sched", domainId: "x", ownerId: "on", scope: "full", status: "pending", createdAt: new Date(NOW - DAY), frozenConfig: { trigger: "schedule" } },
    { id: "user", domainId: "y", ownerId: "on", scope: "full", status: "pending", createdAt: new Date(NOW - DAY), frozenConfig: {} },
  ];
  runCalls = []; processCalls = []; refuse = null;
}

test("재진단 입력: 직전 설정의 모드·엔진·주제 키워드만, 고른 키워드 id·내부 상태는 넘기지 않고 예약 표시", () => {
  const input = reauditInput("d", { mode: "crawl", engines: ["google"], keywords: ["a"], keywordIds: ["k"], autoRankings: true, host: "h" }, "2026-12-20");
  assert.deepEqual(input, { domainId: "d", runKey: "reaudit-2026-12-20", mode: "crawl", engines: ["google"], keywords: ["a"], trigger: "schedule" });
});

test("켠 소유자의 주기 지난 도메인만 시작(순위 진단은 기준이 아님, 진행 중·첫 진단 전·꺼진 소유자 제외)", async () => {
  seed();
  const r = await runScheduledReaudits(NOW);
  assert.deepEqual(runCalls.map((c) => [c.input.domainId, c.scope]), [["due", "full"]]);
  assert.equal(runCalls[0].input.trigger, "schedule");
  assert.equal(runCalls[0].input.keywordIds, undefined);
  assert.deepEqual(r.started, ["new-due"]);
  assert.deepEqual(r.skipped, { not_due: 1, pending: 1, no_template: 1 });
});

test("거절(월 한도·예산)은 건너뛰고 다음 도메인으로", async () => {
  seed();
  audits.find((a) => a.id === "a-fresh").createdAt = new Date(NOW - 30 * DAY);
  refuse = "due";
  const r = await runScheduledReaudits(NOW);
  assert.deepEqual(runCalls.map((c) => c.input.domainId), ["due", "fresh"]);
  assert.equal(r.skipped.refused, 1);
});

test("이어 가기: 예약 표시 진단만 유료 제출 경로(collectOnly 아님)로, 끝나면 멈춘다 — 사용자 진단은 건드리지 않음", async () => {
  seed();
  await runScheduledReaudits(NOW);
  const ids = [...new Set(processCalls.map((c) => c.id))];
  assert.deepEqual(ids, ["sched"]);
  assert.ok(processCalls.every((c) => c.options === undefined || c.options.collectOnly !== true));
  assert.equal(processCalls.length, 2, "끝난 뒤 더 부르지 않는다");
});
