/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, Buffer, process, Request */
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
require.cache[require.resolve('../../prisma.ts')] = { exports: { prisma: {} } };
require.cache[require.resolve('../../auth.ts')] = { exports: { requireSession: async () => ({ user: { id: 'test-owner' } }) } };
const { createImageDrafts, SLOT_PROMPTS } = require('../extensions/image-draft.ts');
const { base64ToBytes, readPngDimensions } = require('../../image/png.ts');
const { calcImageKrw } = require('../../openai/image.ts');
const { ESTIMATE_KRW_PER_IMAGE } = require('../extensions/image-slots.ts');
const { adImageDraftBodySchema } = require('../../../schemas/ads-image-draft.ts');
const { CostLimitExceededError } = require('../../billing/limits.ts');
const { checkIconImage } = require('../extensions/image-check.ts');
const { generateSquareIcon, ImageResponseError } = require('../../openai/image.ts');

process.env.OPENAI_IMAGE_MODEL = 'gpt-image-1-mini';
function png() {
  const b = Buffer.alloc(33); Buffer.from([137,80,78,71,13,10,26,10]).copy(b);
  b.writeUInt32BE(13, 8); b.write('IHDR', 12); b.writeUInt32BE(1024, 16); b.writeUInt32BE(1024, 20);
  return b.toString('base64');
}
function fixture(options = {}) {
  const calls = [], entries = [];
  const images = { images: { generate: async (params, opts) => {
    calls.push(['image', params, opts]);
    if (options.unavailable) throw Error('private');
    return { data: [{ b64_json: options.b64 === undefined ? png() : options.b64 }] };
  } } };
  const llm = { chat: { completions: { create: async (params, opts) => {
    calls.push(['vision', params, opts]);
    if (options.visionFail) throw Error('private');
    return { choices: [{ message: { content: options.answer ?? JSON.stringify({ hasText: false, hasLogo: false, hasContact: false, hasBorderOrMargin: false, isComposite: false, notes: '' }) } }], usage: options.usage };
  } } } };
  return { calls, entries, deps: { images, llm, costGate: async () => {}, record: async e => { if (options.ledgerFail) throw Error(); entries.push(e); } } };
}
test('PNG headers and strict request validation', () => {
  assert.deepEqual(readPngDimensions(base64ToBytes(png())), { width: 1024, height: 1024 });
  assert.equal(readPngDimensions(Uint8Array.from([255,216,255])), null);
  assert.equal(readPngDimensions(base64ToBytes(png()).slice(0, 24)), null);
  assert.equal(base64ToBytes('bad!'), null);
  assert.equal(adImageDraftBodySchema.safeParse({ slot: 'bad' }).success, false);
  assert.equal(adImageDraftBodySchema.safeParse({ extra: 1 }).success, false);
  assert.equal(adImageDraftBodySchema.safeParse({}).success, false);
  assert.equal(calcImageKrw(), ESTIMATE_KRW_PER_IMAGE);
});
test('single image uses exact options, records before vision, and totals costs', async () => {
  const f = fixture(); const data = await createImageDrafts('owner', 'sub2', f.deps);
  assert.equal(data.images.length, 1); assert.deepEqual(data.failed, []);
  assert.equal(data.costKrw, f.entries.reduce((n, e) => n + e.krw, 0));
  assert.equal(f.entries.length, 2); assert.equal(f.entries[0].krw, 100);
  assert.deepEqual(f.calls[0][2], { timeout: 120000, maxRetries: 0 });
  assert.equal(f.calls[0][1].response_format, undefined); assert.equal(f.calls[0][1].output_format, 'png');
  assert.deepEqual(f.calls[1][2], { timeout: 60000, maxRetries: 0 });
  assert.ok(f.entries[1].tokensIn >= 1000); assert.equal(f.entries[1].tokensOut, 300);
  for (const prompt of Object.values(SLOT_PROMPTS)) for (const term of ['no text', 'no letters', 'no numbers', 'no logo', 'no watermark', 'no border', 'no margin', 'no collage', 'no split panels', 'no real people']) assert.ok(prompt.includes(term));
});
test('invalid, missing, unavailable and vision failures preserve accounting', async () => {
  for (const b64 of ['', Buffer.from('jpeg').toString('base64')]) {
    const f = fixture({ b64 }); await assert.rejects(createImageDrafts('o', 'main', f.deps), e => e.code === 'ads_image_invalid' && e.details.costKrw === 100);
    assert.equal(f.entries.length, 1); assert.equal(f.calls.length, 1);
  }
  const f = fixture({ unavailable: true });
  await assert.rejects(createImageDrafts('o', 'main', f.deps), e => e.code === 'ads_image_unavailable' && e.details.chargeUnknown);
  const v = fixture({ answer: 'invalid JSON' }); const out = await createImageDrafts('o', 'main', v.deps);
  assert.equal(out.images[0].check, null); assert.equal(v.entries.length, 2);
});
test('preflight, ledger and response size', async () => {
  const limited = fixture(); limited.deps.costGate = async () => { throw new CostLimitExceededError(); };
  await assert.rejects(createImageDrafts('o', 'main', limited.deps), e => e.code === 'ads_cost_limit'); assert.equal(limited.calls.length, 0);
  const dbError = new Error('db down'); limited.deps.costGate = async () => { throw dbError; };
  await assert.rejects(createImageDrafts('o', 'main', limited.deps), e => e === dbError);
  const ledger = fixture({ ledgerFail: true }); await assert.rejects(createImageDrafts('o', 'main', ledger.deps), e => e.code === 'ads_cost_ledger_failed'); assert.equal(ledger.calls.length, 1);
  const huge = Buffer.alloc(3_000_100); Buffer.from(png(), 'base64').copy(huge);
  const large = fixture({ b64: huge.toString('base64') }); await assert.rejects(createImageDrafts('o', 'main', large.deps), e => e.code === 'ads_image_too_large');
  process.env.OPENAI_IMAGE_MODEL = 'dall-e-3';
  try { await assert.rejects(createImageDrafts('o', 'main', limited.deps), e => e.code === 'ads_image_model_unsupported'); } finally { process.env.OPENAI_IMAGE_MODEL = 'gpt-image-1-mini'; }
});
test('vision validation, detection, usage and failures', async () => {
  const detected = { hasText: true, hasLogo: true, hasContact: false, hasBorderOrMargin: false, isComposite: true, notes: 'x'.repeat(350) };
  const f = fixture({ answer: JSON.stringify(detected), usage: { prompt_tokens: 123, completion_tokens: 45, total_tokens: 168 } });
  const out = await createImageDrafts('o', 'main', f.deps);
  assert.equal(out.images[0].check.hasText, true); assert.equal(out.images[0].check.notes.length, 300);
  assert.equal(f.entries[1].tokensIn, 123); assert.equal(f.entries[1].tokensOut, 45);
  for (const answer of ['{}', JSON.stringify({ ...detected, hasText: 'true' })]) {
    const bad = fixture({ answer }); assert.equal((await createImageDrafts('o', 'main', bad.deps)).images[0].check, null);
    assert.equal(bad.entries.length, 2);
  }
  const failed = fixture({ visionFail: true });
  const checked = await checkIconImage(png(), 'o', failed.deps.record, failed.deps.llm, 'main');
  assert.deepEqual(checked, { check: null, costKrw: 0 }); assert.equal(failed.entries.length, 0);
});
test('missing image response has its own error', async () => {
  await assert.rejects(generateSquareIcon('prompt', { images: { generate: async () => ({ data: [{}] }) } }), ImageResponseError);
});
test('route rejects malformed JSON, missing or unknown slot and extra fields', async () => {
  process.env.ADS_OWNER_IDS = 'test-owner';
  const { POST } = require('../../../app/api/ads/extensions/image-drafts/route.ts');
  for (const body of ['{', '{}', '{"slot":"bad"}', '{"slot":"main","extra":1}']) {
    const response = await POST(new Request('http://localhost/api/ads/extensions/image-drafts', {
      method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json' }, body,
    }));
    assert.equal(response.status, 400);
  }
});
