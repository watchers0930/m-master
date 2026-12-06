/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require */
require("../../visibility/__tests__/register.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");

const ACTIVE = ["pending", "claimed", "submitted"];

// 공유 인메모리 상태 — prisma·processAudit 목이 함께 조작한다.
let audits = [];
let tasks = [];
let processCalls = [];
let failAudit = null;
let clock = 1000;
let markFails = null;
let countFails = null;

function active(t) {
  return ACTIVE.includes(t.status);
}
function collectable(t) {
  return active(t) && t.vendorTaskId && (!t.leaseUntil || t.leaseUntil <= Date.now());
}

// 미확정 예약금 정리는 실 DB 테스트(visibility/uncertain-settle·seo/metrics.database)가 검증한다 — 여기서는 수거 로직만 본다.
require.cache[require.resolve("../../visibility/uncertain-sweep.ts")] = {
  exports: { settleUncertainForAllOwners: async () => ({ settled: 0, failed: 0 }) },
};
require.cache[require.resolve("../../prisma.ts")] = {
  exports: {
    prisma: {
      seoAudit: {
        // 코드가 보낸 정렬(orderBy)을 그대로 따른다 — 목이 스스로 순서를 정하면 회전 기준 회귀를 못 잡는다.
        findMany: async ({ take, orderBy }) => {
          const keys = (Array.isArray(orderBy) ? orderBy : [orderBy]).filter(Boolean);
          const cmp = (x, y) => {
            for (const k of keys) {
              const [field, spec] = Object.entries(k)[0];
              const dir = (typeof spec === "string" ? spec : spec.sort) === "desc" ? -1 : 1;
              const nullsFirst = typeof spec === "object" && spec.nulls === "first";
              const a = x[field] ?? null, b = y[field] ?? null;
              if (a === b) continue;
              if (a === null) return nullsFirst ? -1 : 1;
              if (b === null) return nullsFirst ? 1 : -1;
              return dir * (a - b);
            }
            return 0;
          };
          const rows = audits
            .filter((a) => {
              if (a.status !== "pending") return false;
              const own = tasks.filter((t) => t.auditId === a.id);
              const someCollectable = own.some(collectable);
              // 활성 태스크 0 + autoRankings!=true 인 고아만 마감 대상.
              const noneActive = !own.some(active) && a.autoRankings !== true;
              return someCollectable || noneActive;
            })
            .sort(cmp)
            .slice(0, take);
          return rows.map((a) => ({ id: a.id, domain: { ownerId: a.ownerId } }));
        },
        update: async ({ where, data }) => {
          if (where.id === markFails) throw Object.assign(new Error("Record to update not found."), { code: "P2025" });
          const a = audits.find((x) => x.id === where.id);
          if (data.resumeAttemptedAt) a.resumeAttemptedAt = ++clock; // 시각은 단조 증가로 흉내
          return a;
        },
      },
      seoTask: {
        count: async ({ where }) => {
          if (where.auditId === countFails) throw new Error("db hiccup");
          const statuses = where.status.in;
          const needEligible = Array.isArray(where.OR);
          const needVendor = where.vendorTaskId !== undefined;
          return tasks.filter(
            (t) =>
              t.auditId === where.auditId &&
              statuses.includes(t.status) &&
              (!needVendor || !!t.vendorTaskId) &&
              (!needEligible || !t.leaseUntil || t.leaseUntil <= Date.now()),
          ).length;
        },
      },
    },
  },
};

require.cache[require.resolve("../audit.ts")] = {
  exports: {
    // processAudit(collectOnly) 재현: vendorTaskId 있는 가장 오래된 2건만 수거 — ready면 completed.
    // 활성 태스크가 없으면 상태만 마감(여기선 조작 없음 = synthesize no-op).
    processAudit: async (ownerId, auditId, options = {}) => {
      processCalls.push({ ownerId, auditId, options });
      if (failAudit === auditId) throw new Error("boom");
      const pool = tasks.filter((t) => t.auditId === auditId && collectable(t));
      const picked = pool.sort((x, y) => x.order - y.order).slice(0, 2);
      for (const t of picked) {
        if (t.ready) t.status = "completed";
        t.leaseUntil = null;
        t.updatedAt = ++clock; // claim·수거가 행을 갱신한다(Prisma @updatedAt)
      }
    },
  },
};

const { resumeBatch } = require("../resume-batch.ts");

function seed({ auditTasks, failOn = null, autoRankingsAudits = [] }) {
  audits = [];
  tasks = [];
  processCalls = [];
  failAudit = failOn;
  let order = 0;
  for (const [auditId, specs] of Object.entries(auditTasks)) {
    audits.push({
      id: auditId,
      ownerId: `owner-${auditId}`,
      status: "pending",
      createdAt: order,
      resumeAttemptedAt: null,
      autoRankings: autoRankingsAudits.includes(auditId),
    });
    for (const spec of specs) {
      tasks.push({
        id: `${auditId}-${order}`,
        auditId,
        status: spec.status ?? "submitted",
        vendorTaskId: spec.vendorTaskId ?? (spec.status === "pending" ? null : "v-" + order),
        leaseUntil: null,
        ready: spec.ready ?? true,
        updatedAt: order,
        order: order++,
      });
    }
  }
}

function statuses(auditId) {
  return tasks.filter((t) => t.auditId === auditId).map((t) => t.status);
}

test("제출된(vendorTaskId) 태스크를 여러 패스로 모두 수거한다", async () => {
  seed({ auditTasks: { a: Array.from({ length: 8 }, () => ({ ready: true })) } });
  const result = await resumeBatch({ limit: 10, passes: 6 });
  assert.equal(result.scanned, 1);
  assert.equal(result.processed[0].collected, 8);
  assert.ok(statuses("a").every((s) => s === "completed"));
  assert.equal(result.processed[0].passes, 4); // 8건 / 2건 = 4패스
  // collectOnly로 호출됐는지
  assert.ok(processCalls.every((c) => c.options.collectOnly === true));
});

test("미제출 pending 태스크는 수거(과금) 대상이 아니다", async () => {
  seed({ auditTasks: { a: [{ status: "pending" }, { status: "pending" }] } });
  const result = await resumeBatch({ limit: 10, passes: 6 });
  // 활성 태스크(pending)는 있지만 vendorTaskId 없음 → some-collectable 아님, none-active도 아님 → 스캔 제외
  assert.equal(result.scanned, 0);
  assert.ok(statuses("a").every((s) => s === "pending"));
});

test("모든 태스크 종결됐는데 pending인 고아 감사를 마감 처리한다", async () => {
  // settled만 있고 활성 태스크 0 → none-active 조건으로 선택되어 processAudit(synthesize) 1회
  seed({ auditTasks: { a: [{ status: "completed" }, { status: "partial" }] } });
  const result = await resumeBatch({ limit: 10, passes: 6 });
  assert.equal(result.scanned, 1);
  assert.equal(result.processed[0].passes, 1);
  assert.equal(result.processed[0].collected, 0);
});

test("autoRankings 대기(활성0) 감사는 기아 유발하지 않게 스캔에서 제외한다", async () => {
  // 연구 완료 후 순위 미예약 구간: 활성 태스크 0 + autoRankings=true → synthesize가 pending 유지.
  seed({ auditTasks: { a: [{ status: "completed" }] }, autoRankingsAudits: ["a"] });
  const result = await resumeBatch({ limit: 10, passes: 6 });
  assert.equal(result.scanned, 0);
});

test("벤더 대기분만 남으면 무한 재시도 없이 1패스로 멈춘다", async () => {
  seed({ auditTasks: { a: Array.from({ length: 3 }, () => ({ ready: false })) } });
  const result = await resumeBatch({ limit: 10, passes: 6 });
  assert.equal(result.processed[0].collected, 0);
  assert.equal(result.processed[0].passes, 1);
  assert.ok(statuses("a").every((s) => s === "submitted"));
});

test("passes 상한을 넘지 않는다", async () => {
  seed({ auditTasks: { a: Array.from({ length: 20 }, () => ({ ready: true })) } });
  const result = await resumeBatch({ limit: 10, passes: 3 });
  assert.equal(result.processed[0].passes, 3);
  assert.equal(result.processed[0].collected, 6);
});

test("limit 만큼의 감사만 스캔한다", async () => {
  seed({
    auditTasks: { a: [{ ready: true }], b: [{ ready: true }], c: [{ ready: true }] },
  });
  const result = await resumeBatch({ limit: 2, passes: 6 });
  assert.equal(result.scanned, 2);
  assert.deepEqual(result.processed.map((p) => p.auditId), ["a", "b"]);
});

test("한 감사 실패가 배치 전체를 막지 않는다", async () => {
  seed({
    auditTasks: { a: [{ ready: true }, { ready: true }], b: [{ ready: true }] },
    failOn: "a",
  });
  const result = await resumeBatch({ limit: 10, passes: 6 });
  assert.equal(result.processed.find((p) => p.auditId === "a").error, true);
  assert.equal(result.processed.find((p) => p.auditId === "b").collected, 1);
  assert.ok(statuses("b").every((s) => s === "completed"));
});

test("6-9: 안 끝나는 오래된 감사가 자리를 독점하지 않고 다음 실행에서 뒤 감사를 고른다", async () => {
  seed({ auditTasks: { old: [{ ready: false }, { ready: false }], next: [{ ready: true }] } });
  const first = await resumeBatch({ limit: 1, passes: 6 });
  assert.deepEqual(first.processed.map((p) => p.auditId), ["old"]);
  const second = await resumeBatch({ limit: 1, passes: 6 });
  assert.deepEqual(second.processed.map((p) => p.auditId), ["next"]);
  assert.ok(statuses("next").every((s) => s === "completed"));
});

test("6-9: 크론이 손대지 않는 미제출 유료 작업이 있어도 처리한 감사는 뒤로 간다(codex MED)", async () => {
  // old 는 미제출(pending, vendorTaskId 없음) 작업이 가장 오래된 시각으로 남는다 — 최솟값 기준이면 계속 앞자리였다
  seed({ auditTasks: { old: [{ status: "pending" }, { ready: false }], next: [{ ready: true }] } });
  const first = await resumeBatch({ limit: 1, passes: 6 });
  assert.deepEqual(first.processed.map((p) => p.auditId), ["old"]);
  const second = await resumeBatch({ limit: 1, passes: 6 });
  assert.deepEqual(second.processed.map((p) => p.auditId), ["next"]);
});

test("6-9: 오래 처리되지 않은 고아 감사(마감만 남음)를 먼저 고른다", async () => {
  seed({ auditTasks: { orphan: [{ status: "completed" }], busy: [{ ready: false }] } });
  const result = await resumeBatch({ limit: 1, passes: 6 });
  assert.deepEqual(result.processed.map((p) => p.auditId), ["orphan"]);
});

test("6-9: 작업을 갱신하기 전에 계속 실패하는 감사도 다음 실행에서 뒤로 간다(codex MED)", async () => {
  seed({ auditTasks: { old: [{ ready: true }], next: [{ ready: true }] }, failOn: "old" });
  const runs = [];
  for (let i = 0; i < 3; i++) runs.push((await resumeBatch({ limit: 1, passes: 6 })).processed.map((p) => p.auditId)[0]);
  assert.deepEqual(runs.slice(0, 2), ["old", "next"]);
  assert.ok(statuses("next").every((s) => s === "completed"));
});

test("6-9: 회전 시각 기록이 실패해도(그새 삭제된 감사) 다음 감사는 처리한다(codex 3차 MED)", async () => {
  seed({ auditTasks: { gone: [{ ready: true }], next: [{ ready: true }] } });
  markFails = "gone";
  try {
    const result = await resumeBatch({ limit: 10, passes: 6 });
    assert.equal(result.processed.find((p) => p.auditId === "gone").error, true);
    assert.equal(result.processed.find((p) => p.auditId === "next").collected, 1);
  } finally { markFails = null; }
});

test("6-9: 한 감사의 조회(count) 실패도 그 감사 안에서 격리하고 다음 감사를 처리한다(codex 4차 MED)", async () => {
  seed({ auditTasks: { bad: [{ ready: true }], good: [{ ready: true }] } });
  countFails = "bad";
  try {
    const result = await resumeBatch({ limit: 10, passes: 6 });
    assert.equal(result.processed.find((p) => p.auditId === "bad").error, true);
    assert.equal(result.processed.find((p) => p.auditId === "good").collected, 1);
  } finally { countFails = null; }
});
