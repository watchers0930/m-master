/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, process */
// 아침 보고서 전환 추적(minteq 설계 §4.4·§7 추적) — 실DB(PGlite). 판정은 lib/ads/tracking/verify.ts와 같아야 한다(화면·경고와 일치).
// 노출 중 + 미검증(기간 안 전환 0)과 노출 중 + unknown(기준·동기화 없음)은 둘 다 주의이고 문구가 다르다. 설치됨만으로 '검증됨'이 되지 않는다.
require("../../visibility/__tests__/register.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setupAdsDb } = require("../../ads/__tests__/fixtures/ads-db.cjs");
const packageDir = process.env.PGLITE_SOCKET_PACKAGE;

const NOW = new Date("2026-12-15T23:00:00Z"); // KST 12-16 08:00
const BLOB = "v1:0123456789abcdef:SEALEDCIPHERTEXT";

test("아침 보고서 전환 추적 on a real database", { skip: !packageDir && "Set PGLITE_SOCKET_PACKAGE" }, async (t) => {
  const env = await setupAdsDb(packageDir);
  try {
    const { client } = env;
    const { checkAds } = require("../report/checks/ads.ts");
    const { verificationFor } = require("../../ads/tracking/verify.ts");
    const WCS = "s_125a653948c7";
    const acc = await client.adAccount.create({ data: {
      ownerId: "owner", naverCustomerId: "1234567", label: "베스트라", apiKeyEnc: BLOB, secretKeyEnc: BLOB + "S", keyLast4: "1a2b",
      lastGuardAt: new Date(NOW.getTime() - 600000), lastBizmoneyKrw: 100000, wcsKey: WCS,
      trackingCheck: { status: "installed", checkedAt: new Date(NOW.getTime() - 3600000).toISOString(), url: "https://vestra.ai.kr", foundKeys: [WCS] },
    } });
    const m = (naverId, extra = {}) => ({ ownerId: "owner", adAccountId: acc.id, naverId, name: naverId, ...extra });
    await client.adCampaign.create({ data: m("cmp-1", { userLock: false, lockedBy: null }) });
    await client.adGroup.create({ data: m("grp-A", { parentNaverId: "cmp-1", userLock: false }) });
    await client.adKeyword.create({ data: { ...m("kwd-1", { parentNaverId: "grp-A", userLock: false, inspectStatus: "APPROVED" }), keyword: "전세" } });
    await client.adCreative.create({ data: { ...m("ad-1", { parentNaverId: "grp-A", userLock: false, inspectStatus: "APPROVED" }), headline: "h", description: "d" } });
    const perf = (date, ccnt) => client.adPerformanceDaily.create({ data: { ownerId: "owner", adAccountId: acc.id, entityType: "campaign", naverId: "cmp-1",
      date: new Date(`${date}T00:00:00Z`), impCnt: 100, clkCnt: 5, costKrw: 1000, ccnt } });
    await perf("2026-12-15", 0); // 어제 성과(수집됨)
    const report = async () => { const r = await checkAds({ now: NOW }, client); return { ...r, text: r.lines.join("\n") }; };
    const sameAsScreen = async (r) => {
      const v = (await verificationFor("owner", [await client.adAccount.findUniqueOrThrow({ where: { id: acc.id } })], NOW)).get(acc.id);
      const word = { verified: "네이버 집계 전환 확인", unverified: "네이버 집계 미검증", unknown: "네이버 집계 확인 불가" }[v.state];
      assert.ok(r.text.includes(word), `화면 판정(${v.state})과 같은 문구\n${r.text}`);
    };

    await t.test("기준 없음 + 노출 중 → 주의, '검증 기준 시각 없음', 설치됨은 '미확인' 문구", async () => {
      const r = await report();
      assert.equal(r.level, "warn");
      assert.ok(r.text.includes("노출 가능"), r.text);
      assert.ok(r.text.includes("전환 추적 사이트에 설치됨 (네이버 집계 미확인)"), r.text);
      assert.ok(r.text.includes("⚠️노출 중인데 전환 집계를 확인할 수 없음 — 검증 기준 시각 없음"), r.text);
      assert.equal(r.text.includes("최근 7일 전환 0"), false, "옛 7일 중복 판정은 없어졌다");
      await sameAsScreen(r);
    });

    await t.test("기준 있음 + 동기화 없음 → 주의, '성과 동기화 기록 없음'", async () => {
      await client.adAccount.update({ where: { id: acc.id }, data: { trackingBasisAt: new Date("2026-12-10T00:00:00Z") } });
      const r = await report();
      assert.equal(r.level, "warn");
      assert.ok(r.text.includes("검증 기준 이후 성과 동기화 기록 없음"), r.text);
      await sameAsScreen(r);
    });

    await t.test("동기화 후 전환 0 → 주의, '미검증(설치 실패라는 뜻은 아님)' — unknown 문구와 다르다", async () => {
      await client.adAccount.update({ where: { id: acc.id }, data: { statsSyncedAt: new Date("2026-12-15T21:00:00Z") } });
      const r = await report();
      assert.equal(r.level, "warn");
      assert.ok(r.text.includes("최근 30일 네이버 집계 전환 0 — 미검증(설치 실패라는 뜻은 아님)"), r.text);
      assert.equal(r.text.includes("확인할 수 없음"), false);
      await sameAsScreen(r);
    });

    await t.test("기준 이후 전환 > 0 + 최근 설치 확인 → 검증됨, 전환 추적 주의 없음", async () => {
      await perf("2026-12-12", 2);
      const r = await report();
      assert.ok(r.text.includes("전환 추적 검증됨"), r.text);
      assert.ok(r.text.includes("마지막 2026-12-12"), r.text);
      assert.equal(/⚠️노출 중인데 (최근|전환 집계)/.test(r.text), false, r.text);
      assert.equal(r.level, "ok", r.text);
      await sameAsScreen(r);
      // 설치 확인이 오래되면 검증됐어도 믿지 않는다(주의)
      await client.adAccount.update({ where: { id: acc.id }, data: { trackingCheck: { status: "installed", checkedAt: "2026-12-01T00:00:00Z", url: null, foundKeys: [] } } });
      const r2 = await report();
      assert.equal(r2.level, "warn");
      assert.ok(r2.text.includes("확인이 오래됨"), r2.text);
    });

    await t.test("다른 소유자 행의 전환은 근거가 아니다", async () => {
      await client.adPerformanceDaily.deleteMany({ where: { ccnt: { gt: 0 } } });
      await client.adPerformanceDaily.create({ data: { ownerId: "other", adAccountId: acc.id, entityType: "campaign", naverId: "cmp-other",
        date: new Date("2026-12-13T00:00:00Z"), impCnt: 1, clkCnt: 1, costKrw: 1, ccnt: 9 } });
      const r = await report();
      assert.ok(r.text.includes("네이버 집계 미검증"), r.text);
    });
  } finally { await env.close(); }
});
