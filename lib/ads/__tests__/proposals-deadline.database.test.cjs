/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, process, URL, AbortSignal */
// 요청 마감(propose.ts requestClock) 연결 — 실DB(PGlite) + 가짜 네이버 + 가짜 LLM, 라우트로 호출한다.
// Date.now를 앞당겨(skew) 마감 직전 상황을 만든다: (a) 네이버 조회가 AI 몫을 침범하면 다음 네이버 호출을 보내지 않고 AI 제한이 남은 시간으로 준다,
// (b) AI 호출 뒤 남은 시간이 MIN_LLM_MS 미만이면 교정하지 않고 첫 답을 린트 위반과 함께 저장한다. 진입점의 마감 연결을 빼면 둘 다 실패한다.
// 가짜 훅은 기록·시계 이동만 한다 — 단언은 훅 밖에서.
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setupProposalsEnv, answer, CLEAN, DIRTY } = require('./fixtures/proposals-env.cjs');
const packageDir = process.env.PGLITE_SOCKET_PACKAGE;

test('ads proposal request deadline on a real database', { skip: !packageDir && 'Set PGLITE_SOCKET_PACKAGE' }, async (t) => {
  const p0 = await setupProposalsEnv(packageDir);
  const { env, naver, llmCalls, answers, input, create, selectChannel } = p0;
  const { REQUEST_WORK_MS, LLM_RESERVE_MS, MIN_LLM_MS } = require('../propose.ts');
  const realNow = Date.now;
  let skew = 0;
  Date.now = () => realNow() + skew;
  // 가짜 LLM이 받은 SDK 옵션을 기록하고, 호출마다 onLlm 만큼 시계를 흘린다
  const fakeLlm = require('../../claude/chat.ts').getClient();
  const create0 = fakeLlm.chat.completions.create;
  const llmOpts = [];
  let onLlm = 0;
  fakeLlm.chat.completions.create = async (body, opts) => { llmOpts.push(opts); skew += onLlm; return create0(body, opts); };
  try {
    assert.equal((await selectChannel()).status, 200);
    const naverFn = globalThis.fetch;

    await t.test('(a) Naver research eats the AI reserve → next Naver call not sent, AI timeout = time left', async () => {
      skew = 0; onLlm = 0; llmOpts.length = 0; llmCalls.length = 0; naver.state.calls.length = 0;
      let afterResearch = null;
      env.useFetch(async (url, init) => {
        const res = await naverFn(url, init);
        if (afterResearch === null && new URL(String(url)).pathname === '/keywordstool') {
          skew += REQUEST_WORK_MS - LLM_RESERVE_MS + 1_000; // 네이버 예산을 다 쓴 상황
          afterResearch = naver.state.calls.length;
        }
        return res;
      });
      answers.push(answer(CLEAN));
      const r = await create(input);
      env.useFetch(naverFn);
      assert.equal(r.status, 201, JSON.stringify(r.body));
      assert.ok(afterResearch !== null, '키워드 도구를 호출했다');
      assert.equal(naver.state.calls.length, afterResearch, '예산이 없으면 판매 금지 확인 등 다음 네이버 호출을 보내지 않는다');
      assert.equal(llmOpts.length, 1);
      assert.ok(llmOpts[0].timeout <= LLM_RESERVE_MS - 1_000 && llmOpts[0].timeout > 0, `AI 제한은 남은 시간: ${llmOpts[0].timeout}`);
      assert.ok(llmOpts[0].signal instanceof AbortSignal, '본문 읽기까지 끊는 signal');
    });

    await t.test('(b) no time left after the first AI answer → no repair, lint issues stored for review', async () => {
      skew = 0; llmOpts.length = 0; llmCalls.length = 0;
      onLlm = REQUEST_WORK_MS - MIN_LLM_MS + 1_000; // 첫 AI 호출이 시간을 거의 다 쓴다
      answers.push(answer(DIRTY));
      const r = await create(input);
      onLlm = 0;
      assert.equal(r.status, 201, JSON.stringify(r.body));
      assert.equal(llmCalls.length, 1, '교정 호출을 하지 않는다');
      assert.ok(r.body.data.lintIssueCount > 0, '남은 위반은 기록된다(승인은 위반 0일 때만)');
      assert.equal(r.body.data.status, 'pending_review');
    });
  } finally {
    Date.now = realNow;
    fakeLlm.chat.completions.create = create0;
    await env.close();
  }
});
