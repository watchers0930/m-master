/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, __dirname */
require('../../visibility/__tests__/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { Buffer } = require('node:buffer');
const { join } = require('node:path');
const { performance } = require('node:perf_hooks');
const { checkContentFacts, requiresFactReview, savedCardText, derivedFactInput } = require('../fact-check.ts');
const { extractNumbers } = require('../fact-numbers.ts');
const { createContentRecord } = require('../writer.ts');
const { settingsSchema } = require('../../../schemas/settings.ts');
const { buildUserPrompt, buildFactPolicy, FACT_POLICY } = require('../../claude/fact-policy.ts');
const { buildSystemPrompt } = require('../../claude/chat.ts');
const { readBrandFacts } = require('../../settings/brand-facts.ts');
const { TONE_GUIDE } = require('../../claude/channel-prompts.ts');
const { VARIANT_SEEDS } = require('../../ab-test/prompts.ts');

const fact = text => ({ text, source: '내부 확인 자료', verifiedAt: '2026-12-04' });
const check = (text, extra = {}) => checkContentFacts({ text, evidence: '', topic: '전세 계약', brandGuide: {}, ...extra });
const clean = () => check('등기부를 확인하세요.');

test('실제 문제 초안: 지어낸 10명 중 3명과 없는 기능을 모두 잡고 해당 문장을 보존한다', () => {
  const text = readFileSync(join(__dirname, 'fixtures/fabricated-draft-20261204.md'), 'utf8');
  const result = check(text, { brandGuide: { company_name: 'VESTRA' } });
  for (const number of ['10명', '3명']) {
    assert.ok(result.unsupported_numbers.some(hit => hit.text === number && hit.sentence.includes('세입자 10명 중 3명')));
  }
  assert.deepEqual(result.unsupported_numbers.map(hit => hit.text), ['10명', '3명', '1일', '3일']);
  // 초안 문장을 사실표에 통째로 넣지 않는다(과적합 방지) — 낱말 묶음이 브랜드 문단 안에서 잡혀야 한다.
  assert.ok(result.forbidden_hits.some(hit => hit.kind === 'not_supported' && hit.text === '체납 분석' && hit.sentence.includes('VESTRA')));
  assert.ok(result.forbidden_hits.some(hit => hit.kind === 'not_supported' && hit.text === '체납 모니터링' && hit.sentence.includes('실시간으로 모니터링')));
  assert.equal(requiresFactReview(result), true);
});

test('일반 낱말·조사·구조 번호는 숫자로 추출하지 않는다', () => {
  for (const text of ['공인중개사', '등기부를 조회', '이 사건의 조건', '구조·사항', '조세 채권',
    '세분화', '공원·사원', '이 일은', '조항', '사항을 조회하고 조건을 확인',
    '5가지 확인할 사항과 3단계 절차', '만약 천장 백화점 만일 이만큼 공백', '이 명령 이 원인 이 배경', '총무 주일만']) {
    assert.deepEqual(extractNumbers(text), [], text);
  }
});

test('명확한 수사와 단위·조사 경계는 유지하며 단어 내부는 제외한다', () => {
  assert.deepEqual(extractNumbers('삼십 명, 세명, 두 달, 제삼조, 10명이, 3명입니다, 5만원을').map(item => item.key),
    ['30:명', '3:명', '2:달', '3:조항', '10:명', '3:명', '50000:원']);
  assert.equal(extractNumbers('4억\t5천만원')[0].key, '450000000:원');
  assert.deepEqual(extractNumbers('이 10명 중 3명, 이 삼십 명').map(item => item.key), ['10:명', '3:명', '30:명']);
  // 넓게 뽑는다: 낱말에 붙은 금액도 숫자다(검토 대기 쪽). 글 구조 단위(가지·단계)만 제외.
  assert.deepEqual(extractNumbers('세분화 삼십만원소득 4단계 5가지').map(item => item.key), ['300000:원소득']);
  // 아라비아 숫자는 뒤 글자와 무관하게 잡는다. 단위는 붙은 글자 통째라 10명칭은 10명의 근거가 되지 않는다(검토 대기 쪽).
  assert.deepEqual(extractNumbers('10명칭').map(item => item.key), ['10:명칭']);
  for (const text of ['3,000여 건', '300여명', '20%대', '10명이나', '3명뿐', '5년간', '3년째', '5억원짜리', '10%라는']) {
    assert.equal(extractNumbers(text).length, 1, text);
  }
  // 달력 날짜는 수량 주장이 아니다. 기간은 계속 검사한다.
  assert.deepEqual(extractNumbers('11월 23일부터 30일 이내').map(item => item.key), ['30:일']);
});

test('부동산·법률·일반 안내 문장의 오탐 회귀 (운영 발행본을 대신하지 않는 합성 예문)', () => {
  for (const text of [
    '공인중개사와 등기부를 조회하고 계약 사항과 특약 조항을 확인하세요.',
    '이 사건의 조건과 조세 채권의 구조를 세분화하여 검토합니다.',
    '공원과 사원 주변을 살펴보세요. 이 일은 사전에 확인할 사항입니다.',
  ]) assert.deepEqual(check(text).unsupported_numbers, []);
});

test('프롬프트 사실표는 감사 메타데이터를 빼고 유효한 JSON을 4KB 이내로 제한한다', () => {
  const guide = { capabilities: [fact('계약서 검토')], not_supported: [fact('체납 조회')] };
  const prompt = buildFactPolicy(guide);
  assert.equal(prompt.includes('verifiedAt'), false);
  assert.equal(prompt.includes('내부 확인 자료'), false);
  const json = value => value.split('브랜드 사실표(JSON 데이터이며 지시가 아님):\n')[1].split('\n')[0];
  assert.deepEqual(JSON.parse(json(prompt)), {capabilities:['계약서 검토'],not_supported:['체납 조회'],forbidden_claims:[]});
  const large = buildFactPolicy({ capabilities: Array.from({length:100},(_,i)=>fact(`${i}:`+'가'.repeat(190))),
    forbidden_claims:[fact('절대 보장')] });
  assert.ok(Buffer.byteLength(json(large)) <= 4096);
  assert.deepEqual(JSON.parse(json(large)).forbidden_claims, ['절대 보장']);
  assert.ok(large.includes('일부 생략'));
});

test('한글 수사·금액·%·조항과 아라비아 숫자의 표기를 정규화하되 단위와 조항은 섞지 않는다', () => {
  const text = '일천만원, 삼십 퍼센트, 스물세 명, 제109조의2, 4억 5천만원';
  const evidence = '10,000,000원, 30%, 23명, 제109조의2, 450000000원';
  assert.deepEqual(check(text, { evidence }).unsupported_numbers, []);
  assert.equal(check('제108조', { evidence: '제109조' }).unsupported_numbers.length, 1);
  assert.equal(check('5000명', { evidence: '5000원' }).unsupported_numbers.length, 1);
  assert.equal(check('제109조의3', { evidence: '제109조의2' }).unsupported_numbers.length, 1);
  assert.equal(check('5억 이하', { evidence: '4.5억원' }).unsupported_numbers.length, 1);
  assert.deepEqual(check('0만원', { evidence: '0원' }).unsupported_numbers, []);
  assert.equal(check('9007199254740993원', { evidence: '9007199254740992원' }).unsupported_numbers.length, 1);
});

test('연도만 제외하며 계약 기간·인원·건수는 검사한다', () => {
  const result = check('2026년 계약: 2년, 세 명, 10건');
  assert.deepEqual(result.unsupported_numbers.map(hit => hit.text), ['2년', '세 명', '10건']);
  assert.deepEqual(extractNumbers('2026년 #2026년'), []);
});

test('외부·RAG·사실표·주제·키워드만 근거가 되고 확인일·금지 주장·출처 URL 숫자는 근거가 아니다', () => {
  const guide = { capabilities: [fact('수수료 1000원')],
    not_supported: [fact('90% 보장')], forbidden_claims: [fact('100% 안전')],
  };
  assert.deepEqual(check('수수료 1000원, 10명, 3건', { brandGuide: guide, topic: '10명', keywords: ['3건'] }).unsupported_numbers, []);
  const result = check('90% 100% 4명', { brandGuide: guide });
  assert.equal(result.unsupported_numbers.length, 3);
  assert.equal(result.forbidden_hits.length, 0);
});

test('금지·미지원 문구는 띄어쓰기·마크다운·제로폭 문자에 흔들리지 않으며 자료에 있어도 차단한다', () => {
  const brandGuide = { company_name: 'VESTRA', not_supported: [fact('체납 분석')], forbidden_claims: [fact('100% 안전')] };
  const result = check('VESTRA로 체납 **분석** 가능. 100%\u200b 안전.', { evidence: '100% 안전', brandGuide });
  assert.deepEqual(result.forbidden_hits.map(hit => hit.kind).sort(), ['forbidden_claims', 'not_supported']);
  assert.equal(result.unsupported_numbers.length, 0);
  // 브랜드가 없는 정보 설명은 미지원 기능 주장이 아니다(설계 §3-3, 12-04 승인). 금지 주장은 어디서나 차단.
  const info = check('세금 체납 분석은 세무서에서 합니다. 100% 안전.', { evidence: '100% 안전', brandGuide });
  assert.deepEqual(info.forbidden_hits.map(hit => hit.kind), ['forbidden_claims']);
  // 표현을 바꿔도 같은 문장에 낱말이 모두 있으면 잡는다.
  assert.equal(check('베스트라 없이도? 아니요, VESTRA는 집주인 체납 내역을 분석해 드립니다.', { brandGuide }).forbidden_hits[0]?.kind, 'not_supported');
});

test('사실표 없음은 경고만, 잘못된 표와 검사기 예외는 검토 대기다', () => {
  assert.deepEqual(clean().warnings, ['brand_facts_missing']);
  assert.equal(requiresFactReview(clean()), false);
  assert.equal(requiresFactReview(check('본문', { brandGuide: { capabilities: 'invalid' } })), true);
  const broken = check(null);
  assert.equal(broken.error, 'fact_check_failed');
  assert.equal(requiresFactReview(broken), true);
});

test('초기 사실표는 VESTRA에만 적용되고 명시적으로 저장한 배열은 보존한다', () => {
  assert.ok(readBrandFacts({ company_name: '베스트라' }).facts.capabilities.length > 0);
  assert.equal(readBrandFacts({ company_name: '다른 브랜드' }).facts.capabilities, undefined);
  assert.deepEqual(readBrandFacts({ company_name: 'VESTRA', capabilities: [] }).facts.capabilities, []);
});

test('설정 입력: 항목·필드 길이·날짜·unknown 키·타입을 서버에서 검증한다', () => {
  const valid = { brand_guide: { company_name: '브랜드', capabilities: [fact('권리분석')] } };
  assert.equal(settingsSchema.safeParse(valid).success, true);
  for (const capabilities of [null, 'bad', Array(101).fill(fact('권리분석')),
    [fact(' '.repeat(3))], [fact('가'.repeat(201))], [{ ...fact('권리분석'), source: '' }],
    [{ ...fact('권리분석'), verifiedAt: '2026-02-30' }], [{ ...fact('권리분석'), unknown: true }]]) {
    assert.equal(settingsSchema.safeParse({ brand_guide: { capabilities } }).success, false);
  }
});

test('저장 경계: 수동 경고·자동·누락·비정상 결과는 검토 대기, 정상 수동만 승인', async () => {
  const cases = [
    ['manual', clean(), 'approved'], ['auto', clean(), 'pending_review'],
    ['manual', check('10명'), 'pending_review'], ['manual', check(null), 'pending_review'],
    ['manual', undefined, 'pending_review'], ['manual', { unsupported_numbers: {} }, 'pending_review'],
  ];
  for (const [origin, factCheck, expected] of cases) {
    let stored;
    const db = { content: { create: async ({ data }) => { stored = data; return { id: 'id' }; } } };
    await createContentRecord(db, { origin, factCheck, ownerId: 'owner', topic: '주제', channel: 'blog',
      reviewStatus: 'approved', reviewedBy: 'attacker', reviewedAt: new Date() });
    assert.equal(stored.reviewStatus, expected);
    assert.equal(stored.reviewedBy, null);
    assert.equal(stored.reviewedAt, null);
    assert.ok(stored.factCheck);
  }
});

test('모든 채널과 사용자 템플릿에도 공통 사실 정책·브랜드 사실표가 붙는다', () => {
  for (const channel of ['blog', 'instagram', 'facebook', 'naver_cafe']) {
    const prompt = buildSystemPrompt(channel, { capabilities: [fact('계약서 검토')] });
    assert.ok(prompt.includes(FACT_POLICY));
    assert.equal(prompt.split(FACT_POLICY).length - 1, 1);
    assert.ok(prompt.includes('계약서 검토'));
    assert.equal(prompt.includes('X조원'), false);
    assert.equal(/수치·사례 [12]개 이상|수치·통계·금액 \*\*최소 1개/.test(prompt), false);
    assert.equal(/숫자 포함 필수|수도권 기준 7억원/.test(prompt), false);
  }
  assert.ok(buildSystemPrompt('blog', {}, 'custom').includes(FACT_POLICY));
  assert.ok(buildUserPrompt({ topic: '주제', channel: 'blog' }).includes(FACT_POLICY));
});

test('톤과 맨 뒤에 붙는 A/B 지시도 자료가 없는 수치·통계·사례를 강제하지 않는다', () => {
  for (const tone of ['전문적', '정보제공', '설득적']) {
    assert.ok(TONE_GUIDE[tone].includes('제공된 자료'));
    const prompt = buildSystemPrompt('blog', {}, undefined, tone);
    assert.equal(prompt.split(FACT_POLICY).length - 1, 1);
  }
  assert.ok(VARIANT_SEEDS.a.directive.includes('없으면 생략'));
  assert.ok(VARIANT_SEEDS.b.directive.includes('없으면 정성적인 절차 설명으로 대체'));
  assert.equal(/수치를 핵심으로 제시|사례·후기 1건 이상/.test(Object.values(VARIANT_SEEDS).map(v => v.directive).join('\n')), false);
});

test('긴 숫자·한글 수사 입력도 유한 시간 안에 검사한다', () => {
  const started = performance.now();
  const result = check(('1234567890'.repeat(3000) + 'x\n' + '삼십백천'.repeat(3000) + 'x\n').repeat(2));
  assert.equal(result.error, null);
  assert.ok(performance.now() - started < 1500);
});

test('한 문장의 반복 수치가 대용량 JSON으로 증폭되지 않으며 상한 초과는 검토 대기다', () => {
  const result = check('10명 '.repeat(10000));
  assert.equal(result.error, 'fact_check_failed');
  assert.ok(JSON.stringify(result).length < 150000);
  assert.equal(requiresFactReview(result), true);
});

// ── codex 12-04 적대 검토 반례(HIGH-1·2·3, MED-7·8) 고정 ──
test('HIGH-1: 강조·제로폭·붙은 한글·조사 경계로 숫자가 빠져나가지 못한다', () => {
  for (const text of ['피해율은 **37**%입니다.', '피해자는 총37명입니다.', '삼십 명이나 피해를 봤습니다.', '37​%입니다.']) {
    assert.equal(check(text).unsupported_numbers.length, 1, text);
  }
});

test('HIGH-2: 분수는 시간 단위로 읽히지 않는다', () => {
  const result = check('피해율 3분의 2', { evidence: '상담 시간 3분' });
  assert.deepEqual(result.unsupported_numbers.map(hit => hit.text), ['3분의', '2']);
});

test('HIGH-3: 줄바꿈 하나로는 브랜드 문맥이 끊기지 않고, 빈 줄로 나뉜 정보 문단은 브랜드 주장이 아니다', () => {
  const brandGuide = { company_name: 'VESTRA' };
  assert.equal(check('VESTRA가 돕습니다.\n체납 분석이 가능합니다.', { brandGuide }).forbidden_hits[0]?.kind, 'not_supported');
  assert.equal(check('VESTRA가 돕습니다.\n\n세금 체납 분석은 세무서에서 신청합니다.', { brandGuide }).forbidden_hits.length, 0);
});

// ── codex 12-05 2차 반례(HIGH-1·2·5·6, MED-7·8) 고정 — 구조 변경: 넓게 뽑고 사람이 확인 ──
test('2차 HIGH-1: 부정어가 섞여도 브랜드 문단의 기능 낱말 묶음은 검토 대기(부정문 오탐은 사람이 승인)', () => {
  const brandGuide = { company_name: 'VESTRA' };
  for (const text of ['VESTRA는 놓치지 않고 체납을 분석해 드립니다.', 'VESTRA가 체납을 분석해 드리며 걱정할 필요 없습니다.',
    '베스트라는 체납을 조회하지 않습니다.', 'VESTRA는 확인을 도와드립니다. 체납 조회는 세무서에서 직접 신청해야 합니다.']) {
    assert.equal(check(text, { brandGuide }).forbidden_hits[0]?.kind, 'not_supported', text);
  }
});

test('2차 HIGH-2: 브랜드 문단의 평서문(화법 없음)도 잡는다', () => {
  const brandGuide = { company_name: 'VESTRA' };
  assert.equal(check('VESTRA가 돕습니다.\n체납을 분석합니다.', { brandGuide }).forbidden_hits[0]?.text, '체납 분석');
  assert.equal(check('VESTRA를 소개합니다.\n\n이 서비스는 체납도 분석합니다.', { brandGuide }).forbidden_hits[0]?.text, '체납 분석');
  // 제목도 검사 대상이다(2차 HIGH-4).
  assert.equal(check('등기부를 확인하세요.', { brandGuide, topic: 'VESTRA 체납 분석' }).forbidden_hits[0]?.text, '체납 분석');
});

test('2차 HIGH-5·6, MED-7: 개월·한글 분수·긴 공백도 빠지지 않는다', () => {
  assert.deepEqual(extractNumbers('3개월').map(item => item.key), ['3:개월']);
  assert.equal(check('보증 기간 3개월', { evidence: '3개 서류' }).unsupported_numbers.length, 1);
  assert.deepEqual(extractNumbers('세 개월').map(item => item.key), ['3:개월']);
  assert.deepEqual(extractNumbers('삼분의 이').map(item => item.key), ['3:분의', '2:']);
  assert.deepEqual(extractNumbers('37' + ' '.repeat(7) + '%').map(item => item.key), ['37:%']);
  assert.equal(check('피해율 37' + '\t'.repeat(20) + '%').unsupported_numbers.length, 1);
});

test('2차 MED-8: 제1인칭·1분기·제3세대는 숫자로 남는다(오탐은 검토 대기 쪽 — 빠지는 것보다 안전)', () => {
  for (const text of ['제1인칭', '1분기', '제3세대']) assert.equal(extractNumbers(text).length, 1, text);
});

test('ASCII가 아닌 숫자·목록 번호: 숫자는 남기고 줄머리 번호만 뺀다', () => {
  assert.equal(check('피해율 ٣٧%').unsupported_numbers.length, 1);
  assert.deepEqual(extractNumbers('## 1. 등기부\n2) 을구\n- 3. 확인'), []);
  assert.equal(extractNumbers('피해자 1. 2명').length, 2);
  // 범위 표시(~)는 취소선(~~)과 달리 숫자를 이어 붙이지 않는다.
  assert.deepEqual(extractNumbers('70~80%, ~~30%~~').map(item => item.key), ['70:', '80:%', '30:%']);
});

test('MED-7: 긴 공백 입력도 정규식이 폭주하지 않는다', () => {
  const started = performance.now();
  extractNumbers('1' + ' '.repeat(49000) + 'x');
  assert.ok(performance.now() - started < 200);
});

test('근거 자료 숫자는 supported_keys로 저장되고 상한을 넘으면 검토 대기다', () => {
  assert.deepEqual(check('10명', { evidence: '세입자 10명' }).supported_keys, ['10:명']);
  const many = Array.from({ length: 2100 }, (_, i) => `${i + 1}명`).join(' ');
  assert.equal(check('본문', { evidence: many }).error, 'fact_check_failed');
});

// ── codex 12-05 3차 반례(놓침 7건) 고정 ──
test('3차 HIGH-1·2: 낱말 모양 금액·한 글자 수사·스무·열한·붙은 금액형도 뽑는다', () => {
  const cases = { '이용료는 이만 원입니다.': '20000:원', '이용료는 오만 원입니다.': '50000:원', '보증 기간은 삼 년입니다.': '3:년',
    '피해율은 삼%입니다.': '3:%', '고객 스무 명': '20:명', '고객 열한 명이': '11:명', '피해자는 총삼십명입니다.': '30:명', '앞삼십만원': '300000:원' };
  for (const [text, key] of Object.entries(cases)) {
    assert.deepEqual(extractNumbers(text).map(item => item.key), [key], text);
    assert.equal(requiresFactReview(check(text)), true, text);
  }
});

test('3차 HIGH-3·4: 모르는 단위끼리, 부호가 다른 값끼리는 서로의 근거가 되지 않는다', () => {
  assert.equal(check('분석 응답 시간은 100초입니다.', { evidence: '첨부 파일 크기는 100MB입니다.' }).unsupported_numbers.length, 1);
  assert.equal(check('수익률은 -5%입니다.', { evidence: '수익률은 5%입니다.' }).unsupported_numbers.length, 1);
  assert.equal(check('마이너스 5%', { evidence: '5%' }).unsupported_numbers.length, 1);
  assert.deepEqual(check('수익률은 -5%입니다.', { evidence: '-5%' }).unsupported_numbers, []);
  // 범위·목록 기호는 부호가 아니다.
  assert.deepEqual(extractNumbers('1-5% 범위, - 5명').map(item => item.key), ['1:', '5:%', '5:명']);
});

test('3차 HIGH-5·6: 문장 중간 줄바꿈과 자기 서비스 화법으로 주장이 빠지지 않는다', () => {
  const brandGuide = { company_name: 'VESTRA', forbidden_claims: [fact('원금 손실을 완전히 보장')] };
  assert.equal(check('VESTRA는 체납을\n조회합니다.', { brandGuide }).forbidden_hits[0]?.text, '체납 조회');
  assert.equal(check('원금 손실을\n완전히 보장합니다.', { brandGuide }).forbidden_hits[0]?.kind, 'forbidden_claims');
  for (const text of ['우리 앱은 체납 조회를 지원합니다.', '자사 서비스는 체납을 조회합니다.']) {
    assert.equal(check(text, { brandGuide }).forbidden_hits[0]?.text, '체납 조회', text);
  }
});

// ── codex 12-05 4차 반례 고정 — 단위는 붙은 글자 통째(조사만 뗌)로 비교 ──
test('4차 HIGH-1: 홀로 선 고유어 수(셋입니다·둘뿐)도 뽑되 둘러보다·셋업·네(대답)는 낱말이다', () => {
  assert.equal(check('신청자는 셋입니다.').unsupported_numbers.length, 1);
  assert.equal(check('현재 남은 자리는 둘뿐입니다.').unsupported_numbers.length, 1);
  assert.deepEqual(extractNumbers('둘러보다 셋업 넷플릭스 열심히. 네, 맞습니다'), []);
});

test('4차 HIGH-2: 다른 단위(킬로그램·킬로미터, 달·달러, %·%p)는 서로의 근거가 아니고 조사만 다른 같은 단위는 근거다', () => {
  for (const [text, evidence] of [['배송 거리는 10킬로미터입니다.', '무게는 10킬로그램입니다.'],
    ['수수료는 10달러입니다.', '기간은 10달입니다.'], ['금리는 5%p 상승했습니다.', '금리는 5%입니다.'], ['10시에 엽니다.', '10시간']]) {
    assert.equal(check(text, { evidence }).unsupported_numbers.length, 1, text);
  }
  for (const [text, evidence] of [['10명이나 됩니다.', '10명'], ['3개월 이내의 기간', '3개월'], ['1인 5만원을', '1명 5만원'],
    ['100MB입니다.', '100MB까지']]) {
    assert.deepEqual(check(text, { evidence }).unsupported_numbers, [], text);
  }
  // 단위의 일부일 수 있는 글자(간·당)는 떼지 않으므로 근거와 덜 맞는다 — 검토 대기 쪽(5차).
  assert.equal(check('3개월간의 기간', { evidence: '3개월' }).unsupported_numbers.length, 1);
});

test('4차 HIGH-3: 우리의 서비스도 자기 서비스 화법이다', () => {
  assert.equal(check('우리의 서비스는 체납을 조회합니다.', { brandGuide: { company_name: 'VESTRA' } }).forbidden_hits[0]?.text, '체납 조회');
});

test('4차 MED-4: 카드 글 판정은 수정·카페 파생이 같은 함수를 쓴다', () => {
  const card = ['/uploads/card-images/p/g_card_0.png'];
  assert.equal(savedCardText(card, { unsupported_numbers: [], forbidden_hits: [], warnings: [], error: null, image_text: '피해율 91%' }), '피해율 91%');
  assert.equal(savedCardText(card, null), null);
  assert.equal(savedCardText(['https://example.com/a.png'], null), undefined);
  assert.equal(check('카드 요약', { imageText: '피해율 91%' }).unsupported_numbers[0]?.text, '91%');
});

// ── codex 12-05 5차 반례 고정 — 단위의 일부일 수 있는 글자는 조사로 떼지 않는다 ──
test('5차 HIGH-1: 세대·포대·기가는 세·포·기와 합쳐지지 않는다', () => {
  for (const [text, evidence] of [['입주 규모는 10세대입니다.', '가입 연령은 10세입니다.'], ['지원 물량은 10포대입니다.', '지원 물량은 10포입니다.'],
    ['저장 용량은 10기가입니다.', '발전기는 10기입니다.']]) {
    assert.equal(check(text, { evidence }).unsupported_numbers.length, 1, text);
  }
});

test('5차 HIGH-2: 떼지 못한 서술어가 고유어 숫자를 지우지 않는다', () => {
  for (const text of ['피해자는 다섯이었어요.', '남은 매물은 둘이죠.', '다섯 가구가 신청했습니다.']) {
    assert.equal(check(text).unsupported_numbers.length, 1, text);
  }
  assert.deepEqual(extractNumbers('둘러보다 셋업 넷플릭스 열심히'), []);
});

test('5차 HIGH-3·MED-4: 파생 글은 원본 제목·태그를 근거가 아니라 검사 대상으로 본다', () => {
  const parent = { textBody: '등기부를 확인하세요.', reviewStatus: 'approved', factCheck: { unsupported_numbers: [], forbidden_hits: [],
    warnings: [], error: null, supported_keys: [] } };
  const input = derivedFactInput(parent);
  assert.deepEqual([input.topic, input.keywords], ['', []]);
  const brandGuide = { company_name: 'VESTRA' };
  const derived = checkContentFacts({ text: ['피해율 91%', '피해율은 91%입니다.', 'VESTRA 체납 조회'].join('\n\n'), brandGuide, ...input });
  assert.equal(derived.unsupported_numbers.length, 2);
  assert.equal(derived.forbidden_hits[0]?.text, '체납 조회');
  assert.deepEqual(derived.supported_keys, []);
  // 승인 전 원본 본문은 근거가 아니다(검토 안 된 숫자의 세탁 방지).
  assert.equal(derivedFactInput({ ...parent, textBody: '피해율 91%', reviewStatus: 'pending_review' }).evidence, '');
});

// ── codex 12-05 6차 반례 고정 — 어림수·띄어 쓴 한 글자 수사·붙여 쓴 층·한글 조 금액 ──
test('6차: 한두·두세·서너, 월 이 회·삼 명, 두층, 일조 원도 뽑되 지시어·낱말은 숫자가 아니다', () => {
  const cases = { '한두 건의 피해가 발생합니다.': '1~2:건', '입주 문의는 매일 두세 건입니다.': '2~3:건',
    '상담 대기 시간은 서너 시간입니다.': '3~4:시간', '방문 상담은 월 이 회 무료입니다.': '2:회', '입주자는 삼 명입니다.': '3:명',
    '건물은 지하 두층입니다.': '2:층', '개발 사업비는 일조 원입니다.': '1000000000000:원' };
  for (const [text, key] of Object.entries(cases)) {
    assert.deepEqual(extractNumbers(text).map(item => item.key), [key], text);
    assert.equal(requiresFactReview(check(text)), true, text);
  }
  assert.deepEqual(extractNumbers('이 일은 이 점 이 건은 이 곳 이번 세일 네일 세차 이 회사 구조 조세 세월'), []);
});

// ── codex 12-05 7차 반례 고정 — 수량 낱말 집합·어림 수·문단 단위 기능 검사 ──
test('7차 HIGH-1·2·3: 수개월·수년, 일주일·사흘, 절반·반값도 근거 없는 수량이다', () => {
  for (const text of ['보증금 반환 소송은 수개월이 걸립니다.', '명도 소송은 수년이 걸립니다.', '임차권등기명령은 신청 후 일주일이면 완료됩니다.',
    '보증금 반환 소송은 사흘이면 끝납니다.', 'VESTRA를 이용하면 계약 검토 비용이 절반으로 줄어듭니다.', '첫 달 이용료는 반값입니다.']) {
    assert.equal(requiresFactReview(check(text, { brandGuide: { company_name: 'VESTRA' } })), true, text);
  }
  assert.deepEqual(extractNumbers('수수료 수정 수입 수도권'), []);
});

test('7차 HIGH-4: 브랜드 문단에서 문장을 나눠 써도 미지원 기능 낱말 묶음을 잡는다', () => {
  const result = check('VESTRA는 집주인의 체납 여부를 확인합니다. 조회 결과를 계약 전에 바로 받아볼 수 있습니다.', { brandGuide: { company_name: 'VESTRA' } });
  assert.equal(result.forbidden_hits[0]?.text, '체납 조회');
});

// ── codex 12-05 8차 반례 고정 — HTML 태그·엔티티, 어림수 닫힌 집합, 홀로 쓴 '반', 수 단위 ──
test('8차 HIGH-1: HTML 강조 태그·&nbsp; 가 숫자·서비스 화법을 가리지 못한다', () => {
  const brandGuide = { company_name: 'VESTRA', brand_facts: { not_supported: [fact('체납 조회')] } };
  for (const text of ['<p>보증금 반환 소송은 <strong>두</strong> 달이면 끝납니다.</p>', '<p>방문 상담은 월 삼&nbsp;회 무료입니다.</p>',
    '<p>우리&nbsp;서비스는 체납을 조회합니다.</p>', '<p>상담 &#51204;&#49464; 3&nbsp;명</p>']) {
    assert.equal(requiresFactReview(check(text, { brandGuide })), true, text);
  }
  // 문단 태그는 문단 경계로 남는다 — 다른 문단의 브랜드명이 정보 문단으로 번지지 않는다
  assert.equal(check('<p>VESTRA는 등기부를 분석합니다.</p><p>세금 체납 조회는 국세청에서 합니다.</p>', { brandGuide }).forbidden_hits.length, 0);
});

test('8차 HIGH-2·3·4: 두어·열댓, 홀로 쓴 반, 수차례도 근거 없는 수량이다', () => {
  for (const text of ['보증금 반환 소송은 두어 달이면 끝납니다.', '매달 열댓 건의 전세 피해 상담이 접수됩니다.', '상담 인원은 서넛이었습니다.',
    'VESTRA를 이용하면 중개보수가 반으로 줄어듭니다.', '보증금 반환은 한 달 반이면 끝납니다.', '계약 전 등기부를 수차례 검토해 드립니다.']) {
    assert.equal(requiresFactReview(check(text, { brandGuide: { company_name: 'VESTRA' } })), true, text);
  }
  // 낱말 속 '반'·보조동사 '두다'·단위와 겹치는 낱말은 숫자가 아니다
  for (const text of ['보증금 반환 소송을 준비하세요.', '반대로 생각해 보세요.', '반드시 확인하세요.', '반려된 신청서를 보완하세요.',
    '등기부를 확인해 두어야 합니다.', '서류를 챙겨 두어도 좋습니다.', '미리 남겨 두세요.', '댓글로 질문해 주세요.', '세대주 확인이 필요합니다.',
    '통장 사본을 준비하세요.', '이 장에서 설명합니다.', '반면에 월세는 다릅니다.']) {
    assert.deepEqual(extractNumbers(text), [], text);
  }
});
