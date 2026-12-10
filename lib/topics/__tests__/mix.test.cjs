/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require */
// 12-10 운영 확인: 실검색어 주제(검색량 2,270·1,150)가 6·7위로 밀려 추천 창 TOP 5 에 안 보였다 → 상위 5위에 최소 2개, 점수는 맞바꿈만.
require('../../visibility/__tests__/register.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {ensureEvidenceMix}=require('../mix.ts');
const {buildCandidates}=require('../candidates.ts');
const gap=t=>({topic:t,signal:'ai_visibility_gap',weight:10,factors:{validEngineCount:3}});
const seo=(t,v)=>({topic:t,signal:'seo_keyword',weight:9,seo:{keyword:t.replace(/\s/g,''),searchVolume:v,engine:'naver',auditId:'a'}});
const it=(i,score)=>({candidateIndex:i,score,rank:0,topic:'t'+i,tags:[],reason:''});
const top5=(items,cands)=>[...items].sort((a,b)=>Number(!!cands[b.candidateIndex-1].strategy)-Number(!!cands[a.candidateIndex-1].strategy)||b.score-a.score).slice(0,5);
test('운영 12-10 형태(공백 5개 100~80, 실검색어 75·70) → 상위 5위에 실검색어 2개, 새 점수 없이 맞바꿈',()=>{
 const cands=[gap('a'),gap('b'),gap('c'),gap('d'),gap('e'),seo('임대인 세금 체납 확인',2270),seo('선순위 보증금 확인',1150)];
 const items=[it(1,100),it(2,95),it(3,90),it(4,85),it(5,80),it(6,75),it(7,70)];
 const out=ensureEvidenceMix(items,cands);
 assert.deepEqual(top5(out,cands).map(i=>i.candidateIndex).sort(),[1,2,3,6,7]);
 assert.deepEqual(out.map(i=>i.score).sort((a,b)=>a-b),[70,75,80,85,90,95,100],'점수 집합은 그대로');
 assert.deepEqual(items.map(i=>i.score),[100,95,90,85,80,75,70],'입력은 바꾸지 않는다');
});
test('이미 2개 이상이거나 실검색어 후보가 없으면 그대로, 전략 과제는 밀어내지 않는다',()=>{
 const c1=[seo('x',500),seo('y',400),gap('a'),gap('b'),gap('c'),gap('d')];
 const i1=[it(1,90),it(2,85),it(3,80),it(4,75),it(5,70),it(6,65)];
 assert.deepEqual(ensureEvidenceMix(i1,c1).map(i=>i.score),[90,85,80,75,70,65]);
 const c2=[gap('a'),gap('b')];assert.deepEqual(ensureEvidenceMix([it(1,90),it(2,80)],c2).map(i=>i.score),[90,80]);
 const st=k=>({topic:k,signal:'strategy',weight:10,strategy:{priority:'P0'}});
 const c3=[st('s1'),st('s2'),st('s3'),st('s4'),gap('g'),seo('k',300)];
 const out=ensureEvidenceMix([it(1,60),it(2,60),it(3,60),it(4,60),it(5,99),it(6,50)],c3);
 assert.deepEqual(top5(out,c3).map(i=>i.candidateIndex).sort(),[1,2,3,4,6],'전략 4개 + 실검색어(공백 질문과 맞바꿈)');
 assert.equal(out.find(i=>i.candidateIndex===1).score,60,'전략 점수 불변');
});
test('동점(100)에서도 끝나고 점수 범위를 넘지 않는다',()=>{
 const c=[gap('a'),gap('b'),gap('c'),gap('d'),gap('e'),seo('k',300),seo('m',200)];
 const out=ensureEvidenceMix([1,2,3,4,5,6,7].map(n=>it(n,100)),c);
 assert.ok(out.every(i=>i.score>=0&&i.score<=100));
 assert.equal(top5(out,c).filter(i=>c[i.candidateIndex-1].signal==='seo_keyword').length,2);
});
test('이미 승인된 블로그 글이 겨냥한 검색어(맨 앞 키워드·제목)는 다시 추천하지 않지만, 곁가지 키워드는 막지 않는다',()=>{
 const s=[seo('임대인 세금 체납 확인',2270),seo('전세 계약 주의 사항',640),seo('근저당 확인',1110)];
 const out=buildCandidates({publishedTopics:[],seoKeywords:s,usedKeywords:['임대인세금체납확인','근저당 확인 방법 총정리']});
 assert.deepEqual(out.map(c=>c.topic),['전세 계약 주의 사항']);
 assert.deepEqual(buildCandidates({publishedTopics:[],seoKeywords:s,usedKeywords:['집주인','전세']}).length,3,'짧은 곁가지 단어는 막지 않음');
});
