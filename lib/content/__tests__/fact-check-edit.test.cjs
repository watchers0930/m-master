/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require */
// 수정 경로: 본문·주제·키워드가 바뀌면 생성 때와 같은 검사기로 다시 검사한다(저장된 근거 숫자 + 최신 사실표).
// codex 12-04 HIGH-4·5·6 반례를 그대로 고정한다.
require('../../visibility/__tests__/register.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict');
const version=new Date('2026-12-04T00:00:00Z');
let row,updated;const audits=[];
const tx={
 $queryRaw:async()=>[],
 content:{findFirst:async()=>row,updateMany:async({data})=>{updated=data;return {count:1};}},
 setting:{findUnique:async()=>({brandGuide:{company_name:'VESTRA'}})},
 auditLog:{create:async({data})=>audits.push(data.action)},
};
require.cache[require.resolve('../../prisma.ts')]={exports:{prisma:{$transaction:async fn=>fn(tx)}}};
require.cache[require.resolve('../../auth.ts')]={exports:{requireSession:async()=>{throw Error('unused');}}};
const {updateContentBody}=require('../review.ts');
const clean={unsupported_numbers:[],forbidden_hits:[],warnings:[],error:null,supported_keys:[]};
const base={id:'c',ownerId:'owner',updatedAt:version,status:'draft',origin:'manual',channel:'blog',topic:'전세',keywords:[],reviewStatus:'approved',textBody:'등기부를 확인하세요.',factCheck:clean};
const edit=async(r,data)=>{row={...base,...r};updated=undefined;audits.length=0;await updateContentBody('owner','c',version,data);return updated;};

test('근거 숫자 없이 깨끗한 수정은 다시 검사해 승인을 유지한다',async()=>{
 const u=await edit({},{textBody:'등기부 을구에서 근저당을 확인하세요.'});
 assert.equal(u.reviewStatus,undefined);
 assert.equal(u.factCheck.unsupported_numbers.length,0);
 assert.deepEqual(audits,['content.edit']);
});

test('사람이 확정한 글을 고치면 승인은 유지하고 사람 승인 기록만 지운다(codex 12-06 10차 HIGH)',async()=>{
 const u=await edit({reviewedBy:'owner',reviewedAt:version},{textBody:'등기부 을구에서 근저당을 확인하세요.'});
 assert.equal(u.reviewStatus,undefined);
 assert.deepEqual([u.reviewedBy,u.reviewedAt],[null,null]);
 assert.deepEqual(audits,['content.edit','content.review_unconfirm']);
 const images=await edit({reviewedBy:'owner',reviewedAt:version},{bodyImageUrls:['https://example.com/a.png']});
 assert.equal(images.reviewedBy,null,'이미지만 바꿔도 다시 확정해야 한다');
 const other=await edit({channel:'instagram',reviewedBy:'owner',reviewedAt:version},{textBody:'등기부 을구에서 근저당을 확인하세요.'});
 assert.equal(other.reviewedBy,undefined,'블로그가 아닌 글은 사람 승인 기록을 건드리지 않는다');
});

test('HIGH-5: 수정으로 새 주장·숫자를 넣으면 다시 검사해 경고하고 승인을 철회한다',async()=>{
 const u=await edit({},{textBody:'VESTRA는 체납 분석을 합니다. 피해자 999명.'});
 assert.ok(u.factCheck.unsupported_numbers.some(h=>h.text==='999명'));
 assert.ok(u.factCheck.forbidden_hits.some(h=>h.kind==='not_supported'&&h.text==='체납 분석'));
 assert.equal(u.reviewStatus,'pending_review');
 assert.deepEqual(audits,['content.edit','content.review_reset']);
});

test('HIGH-4: 대기 중인 글을 무관하게 고쳐도 기존 미지원 기능 경고가 사라지지 않는다',async()=>{
 const u=await edit({reviewStatus:'pending_review',textBody:'VESTRA는 체납 내역을 분석합니다.'},{textBody:'VESTRA는 체납 내역을 분석합니다. 글자 수정.'});
 assert.ok(u.factCheck.forbidden_hits.some(h=>h.text==='체납 분석'));
});

test('HIGH-6: 검사 기록 없는 옛 수동 글도 허위 본문으로 고치면 검사·승인 철회된다',async()=>{
 const u=await edit({factCheck:null},{textBody:'VESTRA는 체납 분석을 합니다. 피해자는 999명입니다.'});
 assert.equal(u.reviewStatus,'pending_review');
 assert.ok(u.factCheck.unsupported_numbers.length>0&&u.factCheck.forbidden_hits.length>0);
});

test('생성 때 근거 숫자(supported_keys)는 수정 후에도 근거로 남는다',async()=>{
 const u=await edit({factCheck:{...clean,supported_keys:['10:명']}},{textBody:'세입자 10명이 확인했습니다.'});
 assert.equal(u.factCheck.unsupported_numbers.length,0);
 assert.deepEqual(u.factCheck.supported_keys,['10:명']);
});

test('자동 생성 글은 깨끗해도 수정하면 기존 규칙대로 검토 대기',async()=>{
 const u=await edit({origin:'auto'},{textBody:'등기부를 다시 확인하세요.'});
 assert.equal(u.reviewStatus,'pending_review');
});

test('이미지 등 본문 외 수정은 검사 결과를 건드리지 않는다',async()=>{
 const u=await edit({},{bodyImageUrls:['https://example.com/a.png']});
 assert.equal(u.factCheck,undefined);
 assert.equal(u.reviewStatus,undefined);
});

test('2차 HIGH-4: 수정한 제목·태그도 검사하며 저장된 제목 숫자는 근거가 아니다',async()=>{
 const u=await edit({},{topic:'VESTRA 체납 분석 피해자 90%'});
 assert.ok(u.factCheck.forbidden_hits.some(h=>h.text==='체납 분석'));
 assert.ok(u.factCheck.unsupported_numbers.some(h=>h.text==='90%'));
 assert.equal(u.reviewStatus,'pending_review');
 const k=await edit({},{keywords:['피해 77%']});
 assert.ok(k.factCheck.unsupported_numbers.some(h=>h.text==='77%'));
});

test('2차 HIGH-3: 인스타 카드 글의 경고는 제목·캡션만 고쳐도 사라지지 않는다',async()=>{
 const card={...clean,image_text:'VESTRA가 체납을 분석해 드립니다'};
 const urls=['/uploads/card-images/c/g_card_0.png'];
 const u=await edit({channel:'instagram',reviewStatus:'pending_review',bodyImageUrls:urls,factCheck:card},{topic:'새 제목'});
 assert.ok(u.factCheck.forbidden_hits.some(h=>h.text==='체납 분석'));
 assert.equal(u.factCheck.image_text,card.image_text);
 // 카드 글 기록이 없으면 검사할 수 없으므로 검토 대기(fail-closed)
 const legacy=await edit({channel:'instagram',bodyImageUrls:urls,factCheck:null},{topic:'새 제목'});
 assert.equal(legacy.factCheck.error,'fact_check_failed');
 assert.equal(legacy.reviewStatus,'pending_review');
 // 카드를 지운 뒤에는 카드 글을 검사하지 않는다
 const removed=await edit({channel:'instagram',bodyImageUrls:urls,factCheck:card},{topic:'새 제목',bodyImageUrls:[]});
 assert.equal(removed.factCheck.forbidden_hits.length,0);
});

test('3차 MED-7: 이미지만 고쳐도 카드가 남아 있고 카드 글 기록이 없으면 검토 대기',async()=>{
 const urls=['/uploads/card-images/c/g_card_0.png','https://example.com/photo.png'];
 const u=await edit({channel:'instagram',factCheck:null},{bodyImageUrls:urls});
 assert.equal(u.factCheck.error,'fact_check_failed');
 assert.equal(u.reviewStatus,'pending_review');
});
