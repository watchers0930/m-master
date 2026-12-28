/* eslint-disable @typescript-eslint/no-require-imports, no-undef */
const R=require('node:path').resolve(__dirname, '../../..')+'/';
const {test}=require('node:test'), assert=require('node:assert/strict');
const packageDir=process.env.PGLITE_SOCKET_PACKAGE;
require(R+'lib/visibility/__tests__/register.cjs');
const {setupAdsDb,request}=require(R+'lib/ads/__tests__/fixtures/ads-db.cjs');
const ok=(n,c,x)=>assert.ok(c, n + (x === undefined ? '' : ': ' + JSON.stringify(x)));
const {freshness}=require(R+'lib/consulting/freshness.ts');
test('freshness handles the 14-day and future boundaries',()=>{
 const now=Date.parse('2026-12-28T00:00:00Z'), at=n=>new Date(now+n).toISOString();
 assert.equal(freshness('seo',at(-14*864e5),at(0)).state,'fresh');
 assert.equal(freshness('seo',at(-14*864e5-1),at(0)).state,'stale');
 assert.equal(freshness('seo',at(300000),at(0)).state,'fresh');
 assert.equal(freshness('seo',at(300001),at(0)).state,'future');
});
test('SEO redesign isolated database and routes', {skip: !packageDir && 'Set PGLITE_SOCKET_PACKAGE'}, async()=>{
 const env=await setupAdsDb(packageDir);const {client:c,session,db}=env;
 try{
  let fetchCalls=0; env.useFetch(async()=>{fetchCalls++; throw new Error('unexpected external collection')});
  const ov=require(R+'app/api/seo/overview/route.ts'),kw=require(R+'app/api/seo/keywords/route.ts'),rk=require(R+'app/api/seo/rankings/route.ts');
  const get=async(r,p,q)=>{const s=await r.GET(request('GET','/api/seo/'+p+'?'+new URLSearchParams(q)));return{s:s.status,b:await s.json()}};
  const d=(await c.domain.create({data:{ownerId:'owner',url:'a.example.com'}})),x=(await c.domain.create({data:{ownerId:'other',url:'x.example.com'}}));
  const D=d.id;const day=864e5,now=Date.now();
  const audit=(status,cfg,at,scope='full',extra={})=>c.seoAudit.create({data:{domainId:D,scope,status,runKey:crypto.randomUUID(),configHash:'c',frozenConfig:cfg,createdAt:new Date(at),...extra}});
  const K=(keyword,last,o={})=>c.seoKeyword.create({data:{domainId:D,engine:'google',keyword,normalizedKeyword:keyword.toLowerCase(),lastAuditId:last,...o}});
  let e=await get(ov,'overview',{domainId:D});ok('empty overview',e.s===200&&e.b.data.technical.state==='none'&&e.b.data.topic.data.basis===null&&e.b.data.topic.data.current===null&&e.b.data.topic.data.rankings.state==='none',e.b.data);
  const nokey=await audit('completed',{},now-40*day);
  const basis=await audit('partial',{keywords:[],crawledPages:1},now-50*day,'full',{completedAt:new Date(now-50*day)});
  for(let i=0;i<65;i++)await audit('completed',{},now-30*day+i*1000);
  const failed=await audit('failed',{keywords:['z']},now-20*day);
  const pending=await audit('pending',{keywords:['pending']},now-15*day);
  ok('pending newer attempt',(await get(ov,'overview',{domainId:D})).b.data.topic.data.newerAttempt.auditId===pending.id);
  await c.seoAudit.delete({where:{id:pending.id}});
  const rankA=await audit('completed',{},now-10*day,'ranking');
  await audit('completed',{crawledPages:1,requestedPages:1},now-5*day,'technical',{completedAt:new Date(now-5*day),technicalScore:77,coverage:0.5,checks:[{status:'warning'},{status:'pass'},{status:'bogus'},null]});
  const obs=(k,st='not_found_in_range')=>({keyword:k,engine:'google',source:'serp',rank:null,rankAbsolute:null,matchedUrl:null,status:st,returnedRange:8,sourceObservedAt:null});
  const task=(auditId,operation,cp,i='-')=>c.seoTask.create({data:{auditId,ownerId:'owner',operation,itemKey:i,runKey:'r',frozenInput:{},resultCheckpoint:cp}});
  await task(basis.id,'serp_google',{observations:[obs('Moved')]});
  await task(basis.id,'labs_ranked',{observations:'broken'});
  const k1=await K('Direct',basis.id,{searchVolume:10,rankStatus:'not_found_in_range'}),k2=await K('Moved',rankA.id);
  await K('Null',null); await K('Old',nokey.id,{searchVolume:5,rankStatus:'ranked',rank:12});
  await K('Reserved',null,{reservationOnly:true}); const k6=await K('LabsOnly',basis.id); await K('Never',basis.id);
  const rank=(k,a,status,at,o={})=>c.seoRanking.create({data:{domainId:D,keywordId:k.id,auditId:a.id,engine:'google',status,source:'serp',requestedPages:1,returnedRange:8,capturedAt:new Date(at),...o}});
  await rank(k1,basis,'not_found_in_range',now-50*day);await rank(k1,rankA,'no_result',now-10*day,{returnedRange:null});
  await rank(k2,basis,'not_found_in_range',now-50*day);await rank(k2,rankA,'ranked',now-10*day,{rank:3});
  await rank(k6,basis,'ranked',now-50*day,{source:'labs',rank:4});
  for(const tz of ['UTC','Asia/Seoul']){await db.exec(`SET TIME ZONE '${tz}'`);
   e=(await get(ov,'overview',{domainId:D})).b.data;const t=e.topic.data;
   ok(tz+' basis/newer',t.basis.auditId===basis.id&&t.newerAttempt?.auditId===failed.id&&t.basis.createdAt===basis.createdAt.toISOString(),[t.basis,t.newerAttempt]);
   ok(tz+' sets',t.current.total===4&&t.previous.total===2&&t.current.opportunities===1&&t.previous.opportunities===1,[t.current,t.previous]);
   ok(tz+' rank summary',JSON.stringify([t.rankings.data.inside,t.rankings.data.outside,t.rankings.data.labsOnly,t.rankings.data.unmeasured])==='[1,1,1,1]',t.rankings.data);
   ok(tz+' technical insufficient',e.technical.data.score.kind==='insufficient'&&!('score' in e.technical.data.score)&&e.technical.data.counts.warning===1,e.technical.data);
   let cur,rows=[];do{const r=(await get(rk,'rankings',{domainId:D,view:'latest',limit:1,...(cur?{cursor:cur}:{})})).b.data;rows.push(...r.items);cur=r.nextCursor}while(cur&&rows.length<20);
   ok(tz+' latest pages',rows.length===3&&new Set(rows.map(r=>r.id)).size===3,rows.map(r=>[r.keyword,r.verdict,r.status]));
   ok(tz+' summary matches list',t.rankings.data.inside===rows.filter(r=>r.verdict==='inside').length&&t.rankings.data.outside===rows.filter(r=>r.verdict==='outside').length);
   ok(tz+' preserves old valid observation',rows.find(r=>r.keyword==='Direct')?.status==='not_found_in_range');
  }
  const all=[];let cur;do{const r=(await get(kw,'keywords',{domainId:D,set:'current',limit:1,...(cur?{cursor:cur}:{})})).b.data;all.push(...r.items);if(all.length===2)ok('cursor page counts null',r.counts===null);cur=r.nextCursor}while(cur&&all.length<20);
  ok('current pages',all.length===4&&new Set(all.map(a=>a.id)).size===4,all.map(a=>a.keyword));
  ok('current set includes moved keyword',all.some(a=>a.id===k2.id)&&!all.some(a=>a.keyword==='Null'||a.keyword==='Reserved'));
  const p1=(await get(kw,'keywords',{domainId:D,set:'current',limit:1})).b.data.nextCursor,l1=(await get(rk,'rankings',{domainId:D,view:'latest',limit:1})).b.data.nextCursor;
  const another=await c.domain.create({data:{ownerId:'owner',url:'another.example.com'}});
  ok('cursor bound to domain',(await get(kw,'keywords',{domainId:another.id,set:'current',cursor:p1})).s===400);
  for(const [n,r,p,q] of [['set swap',kw,'keywords',{set:'previous',cursor:p1}],['engine swap',kw,'keywords',{set:'current',engine:'google',cursor:p1}],['search swap',kw,'keywords',{set:'current',search:'x',cursor:p1}],['no set',kw,'keywords',{cursor:p1}],['latest device swap',rk,'rankings',{view:'latest',device:'desktop',cursor:l1}],['latest engine swap',rk,'rankings',{view:'latest',engine:'google',cursor:l1}],['latest->history',rk,'rankings',{cursor:l1}],['market mismatch',kw,'keywords',{set:'current',market:'en-US'}],...['from','to','keywordId'].map(key=>['latest+'+key,rk,'rankings',{view:'latest',[key]:key==='keywordId'?D:'2026-12-01'}]),['bad set',kw,'keywords',{set:'x'}],['unknown',ov,'overview',{a:1}]]){const z=await get(r,p,{domainId:D,...q});ok('400 '+n,z.s===400,z.s)}
  ok('history',(await get(rk,'rankings',{domainId:D})).b.data.items.every(i=>'verdict' in i&&'requestedPages' in i));
  ok('dup param',(await ov.GET(request('GET',`/api/seo/overview?domainId=${D}&domainId=${D}`))).status===400);
  for(const [r,p,q] of [[ov,'overview',{}],[kw,'keywords',{set:'current'}],[rk,'rankings',{view:'latest'}]]){ok('404 foreign '+p,(await get(r,p,{domainId:x.id,...q})).s===404);session.user=null;ok('401 '+p,(await get(r,p,{domainId:D,...q})).s===401);session.user='owner'}
  // same-createdAt tie
  const at=new Date(now-1*day);const a1=await audit('completed',{keywords:['a']},at),a2=await audit('completed',{keywords:['b']},at);
  ok('tie id asc',(await get(ov,'overview',{domainId:D})).b.data.topic.data.basis.auditId===[a1.id,a2.id].sort()[0]);
  ok('basis change invalidates cursor',(await get(kw,'keywords',{domainId:D,set:'current',cursor:p1})).s===400);
  ok('basis change invalidates ranking cursor',(await get(rk,'rankings',{domainId:D,view:'latest',cursor:l1})).s===400);
  await c.seoAudit.deleteMany({where:{id:{in:[a1.id,a2.id]}}});
  // Inject independent failures at the Prisma boundary and ensure no exception text leaks.
  const err=console.error, logs=[]; console.error=(...args)=>logs.push(args.join(' '));
  const replace=async(obj,key,fn)=>{
   const original=obj[key]; Object.defineProperty(obj,key,{configurable:true,value:fn});
   try{return await get(ov,'overview',{domainId:D})}
   finally{Object.defineProperty(obj,key,{configurable:true,value:original})}
  };
  try {
   const fail=async()=>{throw new Error('private failure')};
   let z=await replace(c.seoTask,'findMany',fail);
   ok('topic failure isolated',z.b.data.topic.state==='error'&&z.b.data.technical.state==='ok');
   const raw=c.$queryRaw.bind(c);
   z=await replace(c,'$queryRaw',(...args)=>String(args[0]?.strings?.join(' ')).includes('DISTINCT ON')?fail():raw(...args));
   ok('rank failure isolated',z.b.data.topic.data.rankings.state==='error'&&z.b.data.technical.state==='ok');
   const find=c.seoAudit.findFirst.bind(c.seoAudit);
   z=await replace(c.seoAudit,'findFirst',args=>args.select?.checks?fail():find(args));
   ok('technical failure isolated',z.b.data.technical.state==='error'&&z.b.data.topic.state==='ok');
   z=await replace(c.seoAudit,'findFirst',args=>args.select?.checks?find(args):fail());
   ok('freshness failure isolated',z.b.data.freshness.state==='error'&&z.b.data.technical.state==='ok');
   ok('no exception details in logs',logs.length>=4&&logs.every(line=>!line.includes('private failure')));
  } finally {console.error=err}
  assert.equal(fetchCalls,0,'GET routes must not collect external data');
 }finally{await env.close()}
});
