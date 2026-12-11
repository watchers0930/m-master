/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, Buffer */
// 이미지 확장소재 등록 본문(image-apply.ts buildImageBody): 640×640 PNG만, 5MB 이하, 서브링크 3장 서로 다름, /create 경로,
// imagePath = data URI(filename 필수, 공식 #1556), DB에는 해시만(stored). 대조 규칙(rules.ts sameContent): 이미지 서브링크 = 이름·주소, 파워링크 이미지 = 대조 안 함.
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const trap = new Proxy({}, { get: () => new Proxy({}, { get: () => async () => { throw new Error('db touched'); } }) });
require.cache[require.resolve('../../auth.ts')] = { exports: { requireSession: async () => { throw new Error('Unauthorized'); } } };
require.cache[require.resolve('../../prisma.ts')] = { exports: { prisma: trap } };
const { buildImageBody, IMAGE_CREATE_PATH } = require('../extensions/image-apply.ts');
const { sameContent } = require('../extensions/rules.ts');

const png = (w, h, seed = 0) => {
  const b = Buffer.alloc(64, seed);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(b, 0);
  b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'ascii'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
  return b.toString('base64');
};
const code = (fn) => { try { fn(); return 'ok'; } catch (e) { return e.code ?? e.message; } };
const items = (imgs) => imgs.map((image, i) => ({ name: `링크${i + 1}`, final: `https://vestra.ai.kr/p${i}`, image }));

test('power-link image: /create path, data URI with filename, stored keeps only a hash', () => {
  const b = buildImageBody({ type: 'POWER_LINK_IMAGE', image: png(640, 640) });
  assert.equal(b.path, IMAGE_CREATE_PATH);
  assert.match(b.adExtension.imagePath, /^data:image\/png;filename:[^;,]+;base64,/);
  assert.deepEqual(Object.keys(b.stored), ['sha256']);
  assert.ok(!JSON.stringify(b.stored).includes('base64'), 'DB에 이미지 원본을 남기지 않는다');
});

test('sub-link images: exactly the three items with name/final/imagePath, names and urls trimmed, hashes stored', () => {
  const b = buildImageBody({ type: 'IMAGE_SUB_LINKS', items: items([png(640, 640, 1), png(640, 640, 2), png(640, 640, 3)]).map((x) => ({ ...x, name: ` ${x.name} ` })) });
  assert.equal(b.adExtension.length, 3);
  assert.deepEqual(b.adExtension.map((x) => Object.keys(x)), [['name', 'final', 'imagePath'], ['name', 'final', 'imagePath'], ['name', 'final', 'imagePath']]);
  assert.equal(b.adExtension[0].name, '링크1');
  assert.ok(b.stored.every((x) => /^[0-9a-f]{64}$/.test(x.sha256) && !('imagePath' in x)));
});

test('size, format, weight and duplicates are rejected before any Naver call', () => {
  assert.equal(code(() => buildImageBody({ type: 'POWER_LINK_IMAGE', image: png(1024, 1024) })), 'ads_image_invalid');
  assert.equal(code(() => buildImageBody({ type: 'POWER_LINK_IMAGE', image: png(640, 641) })), 'ads_image_invalid');
  assert.equal(code(() => buildImageBody({ type: 'POWER_LINK_IMAGE', image: Buffer.from('GIF89a' + 'x'.repeat(80)).toString('base64') })), 'ads_image_invalid');
  assert.equal(code(() => buildImageBody({ type: 'POWER_LINK_IMAGE', image: 'not base64 !!' })), 'ads_image_invalid');
  const big = Buffer.alloc(5_000_001); Buffer.from(png(640, 640), 'base64').copy(big, 0);
  assert.equal(code(() => buildImageBody({ type: 'POWER_LINK_IMAGE', image: big.toString('base64') })), 'ads_image_invalid');
  const same = png(640, 640, 7);
  assert.equal(code(() => buildImageBody({ type: 'IMAGE_SUB_LINKS', items: items([same, same, png(640, 640, 8)]) })), 'ads_image_invalid', '같은 이미지 2장');
});

test('sameContent: image sub-links match on name+final (Naver returns a stored path), power-link image never matches', () => {
  const sent = [{ name: '권리분석', final: 'https://a.kr/1', sha256: 'x' }, { name: '진단', final: 'https://a.kr/2', sha256: 'y' }, { name: '감시', final: 'https://a.kr/3', sha256: 'z' }];
  const naver = sent.map((x, i) => ({ name: x.name, final: x.final, imagePath: `/MjAy/${i}.png` }));
  assert.equal(sameContent('IMAGE_SUB_LINKS', naver, sent), true);
  assert.equal(sameContent('IMAGE_SUB_LINKS', naver, [...sent.slice(0, 2), { ...sent[2], final: 'https://a.kr/9' }]), false);
  assert.equal(sameContent('POWER_LINK_IMAGE', { imagePath: '/a.png' }, { imagePath: '/a.png' }), false);
});

test('uncertain power-link image: adopt only the single unclaimed one Naver made after the claim (regTm); else unknown', () => {
  const { newPowerLinkImage } = require('../extensions/apply.ts');
  const claim = Date.parse('2026-12-11T06:00:00Z');
  const pli = (id, regTm, extra = {}) => ({ nccAdExtensionId: id, ownerId: 'grp-a', type: 'POWER_LINK_IMAGE', regTm, ...extra });
  assert.equal(newPowerLinkImage([pli('ext-1', '2026-12-11T06:00:05Z')], new Set(), claim)?.nccAdExtensionId, 'ext-1');
  assert.equal(newPowerLinkImage([pli('ext-1', '2026-12-11T05:00:00Z')], new Set(), claim), null, '점유 전에 있던 것');
  assert.equal(newPowerLinkImage([pli('ext-1', '2026-12-11T06:00:05Z'), pli('ext-2', '2026-12-11T06:00:06Z')], new Set(), claim), null, '두 개면 모름');
  assert.equal(newPowerLinkImage([pli('ext-1', '2026-12-11T06:00:05Z')], new Set(['ext-1']), claim), null, '이미 점유된 것');
  assert.equal(newPowerLinkImage([pli('ext-1', null)], new Set(), claim), null, 'regTm 없음 = 모름');
  assert.equal(newPowerLinkImage([pli('ext-1', 'garbage')], new Set(), claim), null);
  assert.equal(newPowerLinkImage([pli('ext-1', '2026-12-11T06:00:05Z', { delFlag: true })], new Set(), claim), null, '삭제된 것');
  assert.equal(newPowerLinkImage([{ ...pli('ext-1', '2026-12-11T06:00:05Z'), type: 'IMAGE_SUB_LINKS' }], new Set(), claim), null, '다른 유형');
});
