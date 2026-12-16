/* eslint-disable @typescript-eslint/no-require-imports */
require("../../visibility/__tests__/register.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { scoreView, coveragePercent, comparability } = require("../score-view.ts");

test("coverage display and score use the same boundary", () => {
  for (const coverage of [0.89, 0.8977, null, NaN])
    assert.equal(scoreView(80, coverage, "v2").kind, "insufficient");
  assert.equal(coveragePercent(0.8977), 89);
  assert.equal(coveragePercent(NaN), null);
  assert.equal(scoreView(80, 0.9, "v2").kind, "score");
  assert.equal(scoreView(NaN, 1, "v2").kind, "insufficient");
});

test("comparison checks version, scope, pages and after coverage", () => {
  const base = { score: 80, coverage: 0.9, version: "v2", scope: "full", mode: "instant", paths: ["/"] };
  assert.equal(comparability({ ...base, coverage: 0.1 }, base).comparable, true);
  assert.deepEqual(comparability(base, { ...base, version: "v1", scope: "technical", paths: ["/other"], coverage: 0.89 }).reasons,
    ["version_changed", "scope_changed", "pages_changed", "insufficient"]);
});
