/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require */
// 2026-11-06 운영 E2E 에서 나온 결함 재현: 전략 후보 탈락 · 경로가 주제가 됨 · "5월 시즌" 예시 복사 · 근거 단위 중복("6명명").
require('../../visibility/__tests__/register.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {ensureStrategyCandidates}=require('../recommend.ts');
const {buildCandidates}=require('../candidates.ts');
const {evidenceTags,evidenceText,boundTopic,ensureStrategyCandidates:_e}=require('../recommend.ts');
const {renderEvidenceTokens}=require('../../consulting/evidence-format.ts');
const pick=(candidateIndex,score)=>({candidateIndex,recommendRank:1,rank:1,topic:'t'+candidateIndex,score,tags:[],reason:''});
test('a strategy candidate the selector dropped is reinstated, replacing the lowest non-strategy pick (≤7 kept)',()=>{
 const candidates=[{topic:'전략 주제',weight:9,signal:'strategy',strategy:{priority:'P1'}},...Array.from({length:8},(_,i)=>({topic:'시즌'+i,weight:8,signal:'season'}))];
 const items=[2,3,4,5,6,7,8].map((n,i)=>pick(n,95-i));
 const out=ensureStrategyCandidates(items,candidates);
 assert.equal(out.length,7);
 assert.ok(out.some(i=>i.candidateIndex===1&&i.topic==='전략 주제'));
 assert.ok(!out.some(i=>i.candidateIndex===8),'lowest-scored season pick is the one replaced');
 assert.equal(ensureStrategyCandidates(out,candidates),out,'nothing to add once included');
});
test('reinstated strategy topics never evict an already-selected higher-priority one (codex repro)',()=>{
 const candidates=[...Array.from({length:7},(_,i)=>({topic:'P2-'+i,weight:8,signal:'strategy',strategy:{priority:'P2'}})),
  ...Array.from({length:3},(_,i)=>({topic:'P0-'+i,weight:10,signal:'strategy',strategy:{priority:'P0'}}))];
 const out=ensureStrategyCandidates([8,9,10].map(n=>pick(n,90)),candidates);
 assert.equal(out.length,7);
 assert.deepEqual(out.slice(0,3).map(i=>i.candidateIndex).sort((a,b)=>a-b),[8,9,10]);
});
test('후보는 근거 있는 것만(공백 질문·실검색어) — 틀 문구로 채우지 않고, 이미 쓴 주제·겹치는 후보는 뺀다(12-10 근본 수정)',()=>{
 const gap={topic:'깡통전세 확인하는 방법',signal:'ai_visibility_gap',weight:10,factors:{validEngineCount:3}};
 const seo={topic:'근저당 확인',signal:'seo_keyword',weight:9,seo:{keyword:'근저당확인',searchVolume:1110,engine:'naver',auditId:'a'}};
 const dup={topic:'근저당확인',signal:'seo_keyword',weight:8,seo:{keyword:'근저당확인',searchVolume:320,engine:'google',auditId:'a'}};
 const out=buildCandidates({publishedTopics:['전세 계약 전 등기부등본 권리분석 체크리스트'],visibilityGaps:[gap],seoKeywords:[seo,dup]});
 assert.deepEqual(out.map(c=>c.topic),['깡통전세 확인하는 방법','근저당 확인']);
 assert.deepEqual(buildCandidates({publishedTopics:[]}),[],'근거가 없으면 후보도 없다(틀 문구 금지)');
 const src=require('node:fs').readFileSync(require.resolve('../candidates.ts'),'utf8');
 assert.ok(!/완벽 가이드|트렌드와 핵심 전략|꼭 알아야 할 핵심/.test(src.replace(/\/\/.*$/gm,'')),'틀 문구 생성 코드 없음');
});
test('근거 태그·문구는 서버가 실제 데이터로 — AI가 지어낸 검색량↑·경쟁도 태그를 쓰지 않는다',()=>{
 const seo={topic:'근저당 확인',signal:'seo_keyword',weight:9,seo:{keyword:'근저당확인',searchVolume:1110,engine:'naver',auditId:'a'}};
 assert.deepEqual(evidenceTags(seo),[{label:'검색량 1,110',type:'t'}]);
 assert.match(evidenceText(seo),/검색량 월 1,110회\(네이버 '근저당확인'\)/);
 assert.deepEqual(evidenceTags({topic:'q',signal:'ai_visibility_gap',weight:10,factors:{validEngineCount:3}}),[{label:'AI 답변 미노출',type:'e'}]);
 assert.deepEqual(evidenceTags({topic:'s',signal:'strategy',weight:10,strategy:{priority:'P0'}}),[{label:'전략 과제',type:'e'}]);
 const src=require('node:fs').readFileSync(require.resolve('../recommend.ts'),'utf8');
 assert.ok(!src.includes('시즌 적중')&&!src.includes('${month}월 시즌'),'근거 없는 시즌·검색량 기준 제거');
});
test('실검색어 후보만 검색어가 그대로 든 제목으로 다듬을 수 있다',()=>{
 const seo={topic:'임대인세금체납확인',signal:'seo_keyword',weight:9,seo:{keyword:'임대인세금체납확인',searchVolume:2270,engine:'naver',auditId:'a'}};
 assert.equal(boundTopic(seo,'임대인 세금 체납 확인 방법, 계약 전 꼭 보세요'),'임대인 세금 체납 확인 방법, 계약 전 꼭 보세요');
 assert.equal(boundTopic(seo,'집주인 세금 확인법'),'임대인세금체납확인','검색어가 빠지면 원문');
 const short={topic:'근저당',signal:'seo_keyword',weight:8,seo:{keyword:'근저당',searchVolume:500,engine:'naver',auditId:'a'}};
 assert.equal(boundTopic(short,'근저당권 말소 방법'),'근저당','검색어 바로 뒤가 글자면 다른 의도 — 거부');
 assert.equal(boundTopic(short,'근저당, 계약 전 확인할 것'),'근저당, 계약 전 확인할 것');
 assert.equal(boundTopic(seo,'계약 전 임대인 세금 체납 확인'),'임대인세금체납확인','검색어로 시작하지 않으면 원문');
 assert.equal(boundTopic({topic:'원문 질문',signal:'ai_visibility_gap',weight:10},'다른 제목'),'원문 질문');
});
test('a unit written after an evidence token is not doubled; other text is untouched',()=>{
 const ev=new Map([['u',{source:'ga4',value:6,unit:'명'}],['r',{source:'ga4',value:100,unit:'%'}]]);
 assert.equal(renderEvidenceTokens('활성 사용자가 {{ev:u}}명으로 참여율 {{ev:r}}%',ev),'활성 사용자가 6명으로 참여율 100%');
 assert.equal(renderEvidenceTokens('{{ev:u}} 방문',ev),'6명 방문');
 assert.equal(renderEvidenceTokens('{{ev:r}}회',ev),'100%회');
});
test('rates show one decimal and tokens glued to words are parenthesised (운영 리포트 문장 재현)',()=>{
 const ev=new Map([['r',{source:'ga4',value:59.184,unit:'%'}],['a',{source:'status',value:'missing'}],['b',{source:'status',value:'partial'}]]);
 assert.equal(renderEvidenceTokens('매우 높은 참여율을 기록했습니다{{ev:r}}.',ev),'매우 높은 참여율을 기록했습니다(59.2%).');
 assert.equal(renderEvidenceTokens('참여율 {{ev:r}}',ev),'참여율 59.2%');
});
test('a value the model cited after the predicate reads as a citation, not a dangling number (운영 v3.5 리포트 문장)',()=>{
 const ev=new Map([['u',{source:'ga4',value:6,unit:'명'}],['r',{source:'ga4',value:59.184,unit:'%'}],['s',{source:'ga4',value:191,unit:'회'}]]);
 assert.equal(renderEvidenceTokens('유기적 검색의 활성 사용자 수가 낮습니다 {{ev:u}}.',ev),'유기적 검색의 활성 사용자 수가 낮습니다(6명).');
 assert.equal(renderEvidenceTokens('참여율이 긍정적으로 나타났습니다 {{ev:r}}. 하지만 세션 수는 부족하며 {{ev:s}}, 개선이 필요합니다.',ev),
  '참여율이 긍정적으로 나타났습니다(59.2%). 하지만 세션 수는 부족하며(191회), 개선이 필요합니다.');
 assert.equal(renderEvidenceTokens('사용자가 가장 많습니다 {{ev:u}}',ev),'사용자가 가장 많습니다(6명)');
 // A value placed after its metric noun is the intended placement and stays inline.
 assert.equal(renderEvidenceTokens('활성 사용자 {{ev:u}}, 세션 {{ev:s}}',ev),'활성 사용자 6명, 세션 191회');
 assert.equal(renderEvidenceTokens('세션 수가 {{ev:s}}입니다',ev),'세션 수가 191회입니다');
 // codex 반례: a noun ending in 다/요/며 followed by an attached counter is an inline quantity.
 assert.equal(renderEvidenceTokens('담요 {{ev:n}}장 지원',new Map([['n',{source:'ga4',value:6}]])),'담요 6장 지원');
});
