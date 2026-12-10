/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require */
// 실검색어 후보: 가장 최근 '주제 키워드' 진단이 갱신한 검색어만, 띄어쓰기 변형 묶기, 검색량 순 10개(12-10 운영 데이터 형태).
require('../../visibility/__tests__/register.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict');
const calls={};
const audits=[{id:'plain',frozenConfig:{keywords:[]}},{id:'seeded',frozenConfig:{keywords:['근저당확인']}},{id:'old',frozenConfig:{keywords:['x']}}];
const rows=[{keyword:'임대인세금체납확인',engine:'naver',searchVolume:2270},{keyword:'근저당확인',engine:'naver',searchVolume:1110},
 {keyword:'근저당 확인',engine:'google',searchVolume:320},{keyword:'근저당확인',engine:'google',searchVolume:320},{keyword:'전세계약주의사항',engine:'naver',searchVolume:640}];
require.cache[require.resolve('../../prisma.ts')]={exports:{prisma:{
 seoAudit:{findMany:async a=>{calls.audit=a;return audits;}},
 seoKeyword:{findMany:async a=>{calls.kw=a;return rows;}},
 seoTask:{findFirst:async a=>{calls.task=a;return {resultCheckpoint:{metrics:[{keyword:'근저당 확인'},{keyword:'근저당확인'}]}};}},
}}};
const {seoKeywordCandidates}=require('../seo-candidates.ts');
test('seo candidates come from the latest seeded audit, merge spacing variants, keep volume order',async()=>{
 assert.deepEqual(await seoKeywordCandidates('o',null),[],'도메인 없으면 없음');
 const out=await seoKeywordCandidates('o','d');
 assert.deepEqual(calls.audit.where,{domainId:'d',domain:{ownerId:'o'},status:{in:['completed','partial']}});
 assert.equal(calls.kw.where.lastAuditId,'seeded','주제 키워드 없는 진단(plain)은 건너뛴다');
 assert.deepEqual(calls.kw.where.searchVolume,{gte:30});
 assert.equal(calls.kw.where.OR[0].engine,'naver');
 assert.equal(calls.kw.where.OR[1].engine,'google');
 assert.ok(calls.kw.where.OR[1].normalizedKeyword,'구글 행은 이번 진단 발견 결과로 한정(seedKeywordScope)');
 assert.deepEqual(out.map(c=>[c.topic,c.seo.keyword,c.seo.searchVolume,c.weight]),[
  ['임대인세금체납확인','임대인세금체납확인',2270,9],['근저당 확인','근저당확인',1110,9],['전세계약주의사항','전세계약주의사항',640,8]]);
 assert.ok(out.every(c=>c.signal==='seo_keyword'&&c.seo.auditId==='seeded'));
});
