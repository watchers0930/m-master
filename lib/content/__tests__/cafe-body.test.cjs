/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require */
// 카페 파생 본문 = 승인된 블로그 본문 그대로(12-11 운영: gpt-4o 가 법률 문장을 다시 써 '1천만 원을 넘는'→'이상' 등 오류) 회귀 테스트(LLM 실호출 없음)
require('../../visibility/__tests__/register.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict');
let modelOutput='';const calls=[];
require.cache[require.resolve('../../claude/chat.ts')]={exports:{CLAUDE_MODEL:'m',calcChatKrw:()=>7,toChatUsage:u=>u,
 getClient:()=>({chat:{completions:{create:async req=>{calls.push(req);return {choices:[{message:{content:modelOutput}}],usage:{prompt_tokens:1,completion_tokens:2}};}}}})}};
const {blogBodyForCafe}=require('../cafe-body.ts');
const {convertBlogToChannel}=require('../../claude/convert.ts');

// 12-11 운영 글(cmxgu1bd…)에서 뽑은 실제 문단 — 감지기가 못 잡는 FAQ·목록 줄과 링크 줄을 함께 담았다
const BLOG=`# 집주인 세금 체납 확인 방법

- 언제: 임대차 계약을 맺은 뒤부터 임대차가 시작되는 날까지
- 조건: 보증금이 1천만 원을 넘는 경우

[이미지: 세무서 민원 창구]

특약이 없으면 계약금을 포기해야 계약을 해제할 수 있고, 중도금 지급처럼 계약 이행에 들어간 뒤에는 그마저 어려울 수 있습니다(민법 제565조).

등기부 확인은 VESTRA로 함께 점검할 수 있습니다.

https://vestra.ai.kr

### Q. 계약 전에 집주인이 동의하지 않으면 확인할 방법이 없나요?
계약 전에는 동의가 필요합니다. 다만 계약 후 임대차 시작일까지는 보증금이 1천만 원을 넘으면 동의 없이 열람할 수 있으니, 계약 직후 바로 확인하세요.`;

test('링크만 빼고 문장은 한 글자도 바꾸지 않는다',()=>{
 const out=blogBodyForCafe(BLOG);
 assert.ok(!/https?:\/\//.test(out),'주소가 남으면 카페 규칙(외부 링크 금지) 위반');
 for(const line of BLOG.split('\n').filter(l=>l.trim()&&!l.startsWith('http')))assert.ok(out.includes(line),line);
 assert.ok(!/\n{3,}/.test(out),'주소 줄이 빠진 자리에 빈 줄이 겹치지 않는다');
});

test('문장 속 링크: [글](주소)는 글만, 괄호 주소·맨 주소는 지운다',()=>{
 assert.equal(blogBodyForCafe('[홈택스](https://hometax.go.kr)에서 신청하세요.'),'홈택스에서 신청하세요.');
 assert.equal(blogBodyForCafe('국세청 홈택스(https://hometax.go.kr)에서 신청하세요.'),'국세청 홈택스에서 신청하세요.');
 assert.equal(blogBodyForCafe('주소 없는 글'),'주소 없는 글');
});

test('주소가 문장 성분이면(뒤에 조사·낱말) 지우지 않고 도메인 글자만 남긴다 — 문장이 깨지지 않게(검토 HIGH)',()=>{
 assert.equal(blogBodyForCafe('인터넷등기소 https://www.iros.go.kr에서 열람할 수 있으며'),'인터넷등기소 www.iros.go.kr에서 열람할 수 있으며');
 assert.equal(blogBodyForCafe('https://www.hometax.go.kr로 접속해 신청합니다(국세징수법 제109조).'),'www.hometax.go.kr로 접속해 신청합니다(국세징수법 제109조).');
 assert.equal(blogBodyForCafe('궁금하면 `https://vestra.ai.kr` 을 방문해 보세요'),'궁금하면 vestra.ai.kr 을 방문해 보세요');
});

test('운영 블로그의 실제 자사 링크 모양(12-14 운영 글 9건 실측)은 줄째·꼬리째 빠지고 서식 기호만 남지 않는다',()=>{
 for(const line of ['> https://vestra.ai.kr','> 서비스 페이지: https://vestra.ai.kr','웹사이트 주소: https://vestra.ai.kr','**https://vestra.ai.kr**','- https://a.com','https://vestra.ai.kr'])
  assert.equal(blogBodyForCafe(`앞\n\n${line}\n\n뒤`),'앞\n\n뒤',line);
 assert.equal(blogBodyForCafe('바로 아래 링크로 방문해 보세요 https://vestra.ai.kr'),'바로 아래 링크로 방문해 보세요');
 assert.equal(blogBodyForCafe('웹사이트에서 자세한 정보를 확인하세요: https://vestra.ai.kr'),'웹사이트에서 자세한 정보를 확인하세요');
 assert.equal(blogBodyForCafe('지금 바로 시작하세요. `https://vestra.ai.kr`'),'지금 바로 시작하세요.');
});

test('블로그 전용 꼬리(--- + **태그:** #…)와 해시태그 줄은 빼고, 본문의 가로줄·# 제목은 둔다(운영 블로그 25건 중 24건이 이 꼬리)',()=>{
 assert.equal(blogBodyForCafe('본문\n\n### Q. 질문\n답\n\n---\n\n**태그:** #전세사기예방 #등기부등본 #VESTRA\n'),'본문\n\n### Q. 질문\n답');
 assert.equal(blogBodyForCafe('# 제목\n\n본문\n\n---\n\n본문2'),'# 제목\n\n본문\n\n---\n\n본문2');
 assert.equal(blogBodyForCafe('#해시 #태그\n본문'),'본문');
});

test('카페 변환: 모델이 본문을 다시 써 와도 버리고 블로그 본문을 싣는다 — 제목·태그만 모델 출력',async()=>{
 modelOutput='[제목] 집주인 세금 체납 확인 방법 | 전세 계약 전 체크\n\n보증금이 1천만 원 이상이면 동의 없이 열람할 수 있습니다.\n\n[태그] 집주인 세금 체납 확인, 미납국세 열람 방법';
 const r=await convertBlogToChannel(BLOG,'주제','naver_cafe',{});
 assert.equal(r.text,blogBodyForCafe(BLOG));
 assert.ok(!r.text.includes('1천만 원 이상'),'모델이 바꾼 법률 문장이 본문에 들어가면 안 된다');
 assert.equal(r.seoTitle,'집주인 세금 체납 확인 방법 | 전세 계약 전 체크');
 assert.deepEqual(r.seoTags,['집주인 세금 체납 확인','미납국세 열람 방법']);
 assert.equal(calls.at(-1).max_completion_tokens,400,'제목·태그만 받으므로 본문 분량 토큰을 쓰지 않는다');
 assert.equal(calls.at(-1).model,'gpt-6-luna');assert.equal(calls.at(-1).reasoning_effort,'none');
});

test('카페 변환: 모델이 형식을 어겨도(제목·태그 없음) 본문은 블로그 그대로, 제목은 호출부 폴백',async()=>{
 modelOutput='엉뚱한 답';
 const r=await convertBlogToChannel(BLOG,'주제','naver_cafe',{});
 assert.equal(r.text,blogBodyForCafe(BLOG));
 assert.equal(r.seoTitle,undefined);
 assert.equal(r.seoTags,undefined);
});

test('인스타·페이스북 변환은 기존대로 모델 출력을 쓴다(이번 변경 범위 밖)',async()=>{
 modelOutput='페이스북 글\n\n#a #b';
 const r=await convertBlogToChannel(BLOG,'주제','facebook',{});
 assert.equal(r.text,modelOutput);
});
