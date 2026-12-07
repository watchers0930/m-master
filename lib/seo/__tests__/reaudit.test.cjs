/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require */
// 6-5 정기 재진단: 켠 소유자만, 주기 지난 도메인만, 직전 전체·키워드 진단 설정으로(고른 키워드 id 제외) 시작하고,
// 예약 표시(trigger=schedule) 진단만 유료 제출을 이어 간다. 사용자 진단은 건드리지 않는다.
require("../../visibility/__tests__/register.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");

const DAY = 864e5;
const NOW = new Date("2026-12-20T03:00:00Z");
let settings, domains, audits, runCalls, processCalls, refuse, statusFails = null, aliveKeywords = ["k1"], onSettingRead = null;

require.cache[require.resolve("../../prisma.ts")] = {
  exports: {
    prisma: {
      setting: {
        // 코드가 보낸 조건(주기 in·ownerId 범위 gte/lt/gt·skip·take)을 그대로 따른다
        findMany: async ({ where, take, skip }) => {
          const r = where.ownerId ?? {};
          return settings.filter((s) => where.seoReauditDays.in.includes(s.seoReauditDays)
              && (r.gte === undefined || s.ownerId >= r.gte) && (r.lt === undefined || s.ownerId < r.lt) && (r.gt === undefined || s.ownerId > r.gt))
            .sort((a, b) => (a.ownerId < b.ownerId ? -1 : 1)).slice(skip ?? 0, (skip ?? 0) + (take ?? Infinity));
        },
        count: async ({ where }) => settings.filter((s) => where.seoReauditDays.in.includes(s.seoReauditDays)).length,
        findUnique: async ({ where }) => { onSettingRead?.(); return settings.find((s) => s.ownerId === where.ownerId) ?? null; },
      },
      domain: { findMany: async ({ where }) => domains.filter((d) => d.ownerId === where.ownerId) },
      seoKeyword: { findMany: async ({ where }) => where.id.in.filter((id) => aliveKeywords.includes(id)).map((id) => ({ id })) },
      seoAudit: {
        count: async ({ where }) => audits.filter((a) => a.domainId === where.domainId && a.status === where.status).length,
        findFirst: async ({ where }) => audits.filter((a) => a.domainId === where.domainId && where.scope.in.includes(a.scope) && where.status.in.includes(a.status))
          .sort((x, y) => y.createdAt - x.createdAt)[0] ?? null,
        findMany: async ({ where }) => audits.filter((a) => a.status === where.status && a.frozenConfig?.[where.frozenConfig.path[0]] === where.frozenConfig.equals
          && settings.some((s) => s.ownerId === a.ownerId && where.domain.owner.settings.some.seoReauditDays.in.includes(s.seoReauditDays)))
          .map((a) => ({ id: a.id, domain: { ownerId: a.ownerId } })),
        update: async () => ({}),
        findUnique: async ({ where }) => { if (where.id === statusFails) throw new Error("db hiccup"); return audits.find((a) => a.id === where.id) ?? null; },
      },
    },
  },
};
// 소유자 잠금은 실DB 관문 테스트(reaudit-gate.database.test.cjs)가 본다 — 여기서는 크론 판단만
require.cache[require.resolve("../../visibility/queries.ts")] = { exports: { lockOwner: async () => "pro" } };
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

test("재진단 입력: 직전 설정의 모드·엔진·주제 키워드·고른 순위 키워드는 그대로, 내부 상태는 빼고 예약 표시", () => {
  const input = reauditInput("d", { mode: "crawl", engines: ["google"], keywords: ["a"], keywordIds: ["k"], autoRankings: true, host: "h" }, "2026-12-20");
  assert.deepEqual(input, { domainId: "d", runKey: "reaudit-2026-12-20", mode: "crawl", engines: ["google"], keywords: ["a"], keywordIds: ["k"], trigger: "schedule" });
});

test("켠 소유자의 주기 지난 도메인만 시작(순위 진단은 기준이 아님, 진행 중·첫 진단 전·꺼진 소유자 제외)", async () => {
  seed();
  const r = await runScheduledReaudits(NOW);
  assert.deepEqual(runCalls.map((c) => [c.input.domainId, c.scope]), [["due", "full"]]);
  assert.equal(runCalls[0].input.trigger, "schedule");
  assert.deepEqual(runCalls[0].input.keywordIds, ["k1"]);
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

test("실패한 진단은 기준이 되지 않는다(codex 5차 MED)", async () => {
  seed();
  audits.find((a) => a.id === "a-due").status = "failed";
  const r = await runScheduledReaudits(NOW);
  assert.equal(runCalls.length, 0);
  assert.equal(r.skipped.no_template, 2);
});

test("'끔'으로 바꾸면 진행 중인 예약 진단도 크론이 더 이상 유료 제출을 하지 않는다(codex 5차 HIGH)", async () => {
  seed();
  settings = [{ ownerId: "on", seoReauditDays: null }];
  await runScheduledReaudits(NOW);
  assert.equal(processCalls.length, 0);
});

test("한 예약 진단의 상태 조회 오류가 다른 예약 진단 처리를 막지 않는다(codex 5차 MED)", async () => {
  seed();
  audits.push({ id: "sched2", domainId: "z", ownerId: "on", scope: "full", status: "pending", createdAt: new Date(NOW - DAY), frozenConfig: { trigger: "schedule" } });
  statusFails = "sched";
  try {
    const r = await runScheduledReaudits(NOW);
    assert.ok(processCalls.some((c) => c.id === "sched2"));
    assert.equal(r.errors, 1);
  } finally { statusFails = null; }
});

test("고른 순위 키워드가 지워졌으면 남은 것만 쓰고, 모두 없으면 자동 순위로 바꾸지 않고 건너뛴다(독립 검토 6·7차 MED)", async () => {
  seed();
  audits.find((a) => a.id === "a-due").frozenConfig = { mode: "instant", keywordIds: ["k1", "gone"] };
  await runScheduledReaudits(NOW);
  assert.deepEqual(runCalls[0].input.keywordIds, ["k1"]);
  seed();
  aliveKeywords = [];
  let r;
  try { r = await runScheduledReaudits(NOW); } finally { aliveKeywords = ["k1"]; }
  assert.equal(runCalls.length, 0);
  assert.equal(r.skipped.keywords_gone, 1);
});

test("켠 소유자가 100명을 넘어도 101번째 소유자의 예약 진단을 이어 간다(codex 배포 후 MED)", async () => {
  seed();
  settings = Array.from({ length: 101 }, (_, i) => ({ ownerId: `owner${String(i).padStart(3, "0")}`, seoReauditDays: 7 }));
  audits.push({ id: "last-owner-sched", domainId: "q", ownerId: "owner100", scope: "full", status: "pending", createdAt: new Date(NOW - DAY), frozenConfig: { trigger: "schedule" } });
  await runScheduledReaudits(NOW);
  assert.ok(processCalls.some((c) => c.id === "last-owner-sched"));
});

test("도메인 확인(DB)이 느려도 시작 단계가 예산을 넘기지 않아 이어 가기가 돈다(codex 배포 후 MED)", async () => {
  seed();
  const realNow = Date.now;
  let fake = realNow();
  Date.now = () => fake;
  const { prisma } = require("../../prisma.ts");
  const realCount = prisma.seoAudit.count;
  prisma.seoAudit.count = async (args) => { fake += 20_000; return realCount(args); }; // 도메인마다 20초 걸리는(매우 느린) DB
  domains.push(...Array.from({ length: 20 }, (_, i) => ({ id: `slow${i}`, ownerId: "on" })));
  try {
    const r = await runScheduledReaudits(NOW);
    assert.ok(r.skipped.time > 0, JSON.stringify(r.skipped));
    assert.ok(processCalls.some((c) => c.id === "sched"), "이어 가기 실행됨");
  } finally { Date.now = realNow; prisma.seoAudit.count = realCount; }
});

test("조회 뒤 '끔'으로 바뀌면 유료 처리 직전 재확인에서 멈춘다(codex 배포 후 HIGH)", async () => {
  seed();
  onSettingRead = () => { settings.find((s) => s.ownerId === "on").seoReauditDays = null; }; // 재확인 시점에 이미 꺼짐
  try {
    const r = await runScheduledReaudits(NOW);
    assert.equal(processCalls.filter((c) => c.id === "sched").length, 0);
    assert.equal(r.disabled, 1);
  } finally { onSettingRead = null; }
});

test("도메인 없는 켠 소유자가 아주 많아도 시작 단계가 시간 예산에서 멈추고 이어 가기가 돈다(codex 배포 후 MED)", async () => {
  seed();
  settings = [{ ownerId: "on", seoReauditDays: 7 }, ...Array.from({ length: 3000 }, (_, i) => ({ ownerId: `e${String(i).padStart(4, "0")}`, seoReauditDays: 7 }))];
  const realNow = Date.now; let fake = realNow(); Date.now = () => fake;
  const { prisma } = require("../../prisma.ts");
  const realDomains = prisma.domain.findMany;
  prisma.domain.findMany = async (args) => { fake += 100; return realDomains(args); }; // 소유자당 0.1초
  try {
    const r = await runScheduledReaudits(NOW);
    assert.ok(processCalls.some((c) => c.id === "sched"), "이어 가기 실행됨");
    assert.ok(r.skipped.time >= 1, JSON.stringify(r.skipped));
  } finally { Date.now = realNow; prisma.domain.findMany = realDomains; }
});

test("소유자가 아무리 많아도 날짜가 바뀌면 시작 위치가 달라져 뒤쪽 소유자도 차례가 온다(상한 없음, codex 배포 후 MED)", async () => {
  seed();
  settings = Array.from({ length: 30 }, (_, i) => ({ ownerId: `o${String(i).padStart(2, "0")}`, seoReauditDays: 7 }));
  const { prisma } = require("../../prisma.ts");
  const seen = new Set(); const realDomains = prisma.domain.findMany;
  prisma.domain.findMany = async (args) => { seen.add(args.where.ownerId); return []; };
  try { for (let d = 0; d < 30; d++) await runScheduledReaudits(new Date(NOW.getTime() + d * DAY)); }
  finally { prisma.domain.findMany = realDomains; }
  assert.equal(seen.size, 30);
});
