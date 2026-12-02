/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, __dirname, process, global, crypto */
require("../../visibility/__tests__/register.cjs");
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {createRequire}=require("node:module");
const packageDir=process.env.PGLITE_SOCKET_PACKAGE;
test("isolated P1 migration, reservations, writer ordering, snapshot and tenant isolation",{skip:!packageDir&&"Set PGLITE_SOCKET_PACKAGE"},async t=>{
 const runtime=createRequire(path.join(packageDir,"package.json"));
 const {PGlite}=runtime("@electric-sql/pglite"),{PGLiteSocketServer}=runtime("@electric-sql/pglite-socket");
 const {PrismaClient}=require("@prisma/client");
 const db=await PGlite.create();let server,client;
 const oldPrices=process.env.SEO_VERIFIED_PRICING_JSON;
 try {
  // 세션 TimeZone 을 UTC 아닌 값으로 고정(try 안 — 실패해도 db.close()) — raw SQL 이 세션 TZ 와 무관하게 UTC(Prisma 저장 기준)로 비교·기록하는지 호스트 TZ 와 상관없이 검증
  await db.exec("SET TIME ZONE 'Asia/Seoul'");
  const root=path.resolve(__dirname,"../../..");
  const ddl=execFileSync(path.join(root,"node_modules/.bin/prisma"),["migrate","diff","--from-empty","--to-schema-datamodel",path.join(root,"prisma/schema.prisma"),"--script"],{encoding:"utf8"})
    .replace(/CREATE EXTENSION[^;]*;/g,"").replace(/vector\(1536\)/g,"TEXT");
  const baseline=ddl.split(";").filter(s=>!/(?:CREATE TABLE|CREATE (?:UNIQUE )?INDEX|ALTER TABLE) "seo_demand_points(?:"|_)/.test(s)).join(";")
    .replace(/ {4}"(?:difficulty|cpc|ad_competition|ad_value)"[^\n]*\n/g,"");
  await db.exec(baseline);
  await db.exec("DROP INDEX seo_tasks_frozen_input_path_idx");
  await db.exec(`INSERT INTO users(id,email,password_hash,updated_at,plan) VALUES ('owner','p1@example.test','unused',now(),'pro'),('foreign','foreign@example.test','unused',now(),'pro');
    INSERT INTO domains(id,owner_id,url) VALUES ('legacy-domain','owner','legacy.example');
    INSERT INTO seo_keywords(id,domain_id,keyword,normalized_keyword,market,engine,competition,updated_at) VALUES ('legacy-keyword','legacy-domain','legacy','legacy','ko-KR','google',0.25,now());`);
  const sql=fs.readFileSync(path.join(root,"prisma/manual-migrations/20261021_minteq_structured_report_p1.sql"),"utf8");
  const [transactionSql, concurrentSql, indexValidation] = sql.split(/(?=CREATE INDEX CONCURRENTLY)|(?<=jsonb_path_ops\);)\n/);
  async function migrate() {
   await db.exec(transactionSql);
   await db.exec(concurrentSql);
   await db.exec(indexValidation);
  }
  await t.test("additive SQL applies twice and preserves float; incompatible columns fail",async()=>{
   await migrate();await migrate();
   assert.equal((await db.query("SELECT competition FROM seo_keywords WHERE id='legacy-keyword'")).rows[0].competition,0.25);
   for(const drift of ['DROP INDEX seo_tasks_frozen_input_path_idx; CREATE INDEX seo_tasks_frozen_input_path_idx ON seo_tasks USING GIN(frozen_input jsonb_ops)',
     'ALTER TABLE seo_keywords ALTER COLUMN cpc TYPE INTEGER',
     'DROP INDEX seo_demand_points_domain_id_market_location_idx; CREATE INDEX seo_demand_points_domain_id_market_location_idx ON seo_demand_points(market)',
     'ALTER TABLE seo_demand_points DROP CONSTRAINT seo_demand_points_domain_id_fkey; ALTER TABLE seo_demand_points ADD CONSTRAINT seo_demand_points_domain_id_fkey FOREIGN KEY(domain_id) REFERENCES domains(id)']) {
    await db.exec('BEGIN;'+drift+';');await assert.rejects(db.exec(transactionSql.replace("COMMIT;", "")+indexValidation));await db.exec('ROLLBACK');
   }
  });
  await t.test("migration preserves a valid GIN index and rebuilds an INVALID index on rerun",async()=>{
   const index=async()=> (await db.query("SELECT indexrelid, indisvalid FROM pg_index WHERE indexrelid=to_regclass('seo_tasks_frozen_input_path_idx')")).rows[0];
   const valid=await index();
   await migrate();
   assert.deepEqual(await index(),valid);
   // Reproduce the catalog state left behind by a failed concurrent build.
   await db.exec("UPDATE pg_index SET indisvalid=false WHERE indexrelid=to_regclass('seo_tasks_frozen_input_path_idx')");
   assert.equal((await index()).indisvalid,false);
   await migrate();
   const rebuilt=await index();
   assert.equal(rebuilt.indisvalid,true);assert.notEqual(rebuilt.indexrelid,valid.indexrelid);
   await migrate();assert.deepEqual(await index(),rebuilt);
  });
  await t.test("provenance containment supports the migration GIN index", async () => {
   await db.exec("SET enable_seqscan=off");
   try {
    const plan = await db.query(`EXPLAIN SELECT id FROM seo_tasks WHERE frozen_input @> '{"keywordIds":["key"]}'::jsonb`);
    assert.match(JSON.stringify(plan.rows), /seo_tasks_frozen_input_path_idx/);
   } finally { await db.exec("RESET enable_seqscan"); }
  });
  server=new PGLiteSocketServer({db,port:0,host:"127.0.0.1"});await server.start();
  const conn=server.getServerConn(),address=conn.startsWith("postgres")?conn:`postgresql://postgres:postgres@${conn}/postgres`;
  client=new PrismaClient({datasources:{db:{url:address+(address.includes("?")?"&":"?")+"connection_limit=1&sslmode=disable"}}});
  require.cache[require.resolve("../../prisma.ts")]={exports:{prisma:client}};
  require.cache[require.resolve("../../auth.ts")]={exports:{requireSession:async()=>({user:{id:"owner"}})}};
  const {scheduleMetricTasks}=require("../metric-scheduling.ts");
  const {writeMetricCheckpoint}=require("../metric-writer.ts");
  const {checkpointSchema}=require("../adapters/types.ts");
  const {claimTask,beginExecution,checkpointTask,taskResult}=require("../tasks.ts");
  const {lockOwner}=require("../../visibility/queries.ts");
  const {metricUnits}=require("../adapters/metric-contract.ts");
  const {estimate}=require("../budget.ts");
  const {collectInput}=require("../../consulting/input.ts");
  const {freezeSnapshot}=require("../../consulting/freeze.ts");
  const {reportDto}=require("../../consulting/data.ts");
  await client.setting.create({data:{ownerId:"owner",budgetMonthly:100000}});
  const domain=await client.domain.create({data:{ownerId:"owner",url:"metrics.example",market:"ko-KR"}});
  const foreignDomain=await client.domain.create({data:{ownerId:"foreign",url:"foreign.example"}});
  const foreignKey=await client.seoKeyword.create({data:{domainId:foreignDomain.id,keyword:"secret",normalizedKeyword:"secret",engine:"google"}});
  const config={host:"metrics.example",market:"ko-KR",scope:"research",engines:["google"],autoRankings:false,metricScheduling:"waiting"};
  const createdAt=new Date(Date.now()-3*86400000);
  const audit=await client.seoAudit.create({data:{domainId:domain.id,market:"ko-KR",scope:"research",runKey:"p1",configHash:"p1",frozenConfig:config,createdAt}});
  const keywords=[];
  for(let i=0;i<12;i++)keywords.push(await client.seoKeyword.create({data:{domainId:domain.id,keyword:`key${i}`,normalizedKeyword:`key${i}`,engine:"google",searchVolume:i,lastAuditId:audit.id}}));
  process.env.SEO_VERIFIED_PRICING_JSON=JSON.stringify(Object.fromEntries(["kw_difficulty","kw_demand","kw_ads"].map(op=>[op,{usdPerUnit:0.001,verifiedAt:new Date(Date.now()-1000).toISOString(),markets:["ko-KR"]}])));
  let tasks;
  await t.test("discovery schedules batches once; plan and claim retain exact reserve",async()=>{
   await Promise.all([scheduleMetricTasks("owner",audit.id),scheduleMetricTasks("owner",audit.id)]);
   tasks=await client.seoTask.findMany({where:{auditId:audit.id},orderBy:[{operation:"asc"},{itemKey:"asc"}]});
   // 키워드 12개: 난이도 2묶음 + 월별 수요 2묶음(10개씩) + 광고 지표 1묶음(호출당 고정 과금이라 한 번에) + 네이버 검색량 1개(무료)
   assert.equal(tasks.length,6);
   assert.deepEqual(tasks.filter(t=>t.operation==="kw_ads").map(t=>[t.itemKey,t.frozenInput.keywords.length]),[["2410:0",12]]);
   const naver=tasks.filter(t=>t.operation==="naver_volume");
   assert.deepEqual(naver.map(t=>[t.status,t.reservedKrw]),[["pending",0]]);
   tasks=tasks.filter(t=>t.operation!=="naver_volume");
   for(const task of tasks)assert.equal(task.reservedKrw,estimate(task.operation,metricUnits(task.operation,task.frozenInput)));
   const candidate=tasks.find(t=>t.operation==="kw_ads");
   const claim=await claimTask("owner",candidate.id);assert.ok(claim);
   assert.equal((await client.seoTask.findUnique({where:{id:claim.id}})).reservedKrw,candidate.reservedKrw);
   await assert.rejects(scheduleMetricTasks("foreign",audit.id));
   // Complete an observed zero CPC/volume through real checkpoint and settlement.
   const cp=checkpointSchema.parse({observedAt:createdAt.toISOString(),adsMetrics:candidate.frozenInput.keywords.map(keyword=>({keyword,cpc:0,searchVolume:0,adCompetition:"LOW",currency:"USD",monthly:[{year:2026,month:9,volume:0}]}))});
   await beginExecution(claim);await checkpointTask(claim,"live-ads",5,cp);await checkpointTask(claim,"live-ads",5,cp);await taskResult(claim,cp);
   assert.equal(await client.costLedger.count({where:{ownerId:"owner",kind:"seo"}}),1);
   assert.equal((await client.seoKeyword.findUnique({where:{id:candidate.frozenInput.keywordIds[0]}})).adValue,0);
  });
  const demand=tasks.find(t=>t.operation==="kw_demand"), input=demand.frozenInput;
  const cp=checkpointSchema.parse({observedAt:createdAt.toISOString(),demandPoints:input.keywords.map(keyword=>({keyword,location:2410,year:input.targetPeriod.toYear,month:input.targetPeriod.toMonth,volume:0}))});
  async function write(task,result){return client.$transaction(async tx=>{await lockOwner(tx,"owner");await writeMetricCheckpoint(tx,task,result);});}
  await t.test("demand upsert is idempotent, delayed older results cannot overwrite newer, IDOR rejected",async()=>{
   await write(demand,cp);await write(demand,cp);
   assert.equal(await client.seoDemandPoint.count({where:{auditId:audit.id}}),input.keywords.length);
   const newerAudit=await client.seoAudit.create({data:{domainId:domain.id,market:"ko-KR",scope:"research",runKey:"newer",configHash:"newer",frozenConfig:{},createdAt:new Date(createdAt.getTime()+1000)}});
   const newerTask={...demand,id:"newer-task",auditId:newerAudit.id};
   await write(newerTask,{...cp,demandPoints:cp.demandPoints.map(p=>({...p,volume:7}))});
   await write(demand,cp);
   assert.equal((await client.seoDemandPoint.findFirst({where:{domainId:domain.id}})).volume,7);
   const bad={...demand,frozenInput:{...input,keywordIds:[foreignKey.id,...input.keywordIds.slice(1)]}};
   await assert.rejects(write(bad,cp));
   await assert.rejects(write(demand,{...cp,demandPoints:[{...cp.demandPoints[0],location:2840}]}));
   await assert.rejects(write(demand,{...cp,demandPoints:[cp.demandPoints[0],cp.demandPoints[0]]}));
   // Restore a matching stored checkpoint and point to make the report's provenance complete.
   await client.seoTask.create({data:{...newerTask,id:"newer-task",frozenInput:input,resultCheckpoint:{...cp,demandPoints:cp.demandPoints.map(p=>({...p,volume:7}))},status:"completed"}});
  });
  await t.test("v2 input/DTO are stored and remain immutable after recapture; detail never calls providers",async()=>{
   const snapshot=freezeSnapshot(await collectInput("owner",{id:domain.id,url:domain.url,market:"ko-KR"},null));
   assert.ok(snapshot.structuredMetrics.demand.length>0);
   const report=await client.consultingReport.create({data:{domainId:domain.id,ownerId:"owner",market:"ko-KR",inputSnapshotHash:"p1",inputSnapshot:snapshot,schemaVersion:"v2",promptVersion:"v2",model:"fixture",attemptId:"test"}});
   const before=JSON.stringify(reportDto(report));
   await client.seoDemandPoint.updateMany({where:{domainId:domain.id},data:{volume:999}});
   assert.equal(JSON.stringify(reportDto(await client.consultingReport.findUnique({where:{id:report.id}}))),before);
   assert.equal((await client.seoKeyword.findUnique({where:{id:"legacy-keyword"}})).competitionIndex,0.25);
  });
  await t.test("checkpoint-only recovery ignores price removal; live IDs never replay; parse failures retain charges",async()=>{
   const inputModule=require("../input.ts");
   require.cache[require.resolve("../input.ts")].exports={...inputModule,publicHost:async h=>h};
   const {executeTask}=require("../execute.ts");
   let calls=0;
   const checkpointTaskRow=tasks.find(t=>t.operation==="kw_difficulty");
   const difficultyCp=checkpointSchema.parse({difficulties:checkpointTaskRow.frozenInput.keywords.map(keyword=>({keyword,difficulty:0}))});
   await client.seoTask.update({where:{id:checkpointTaskRow.id},data:{resultCheckpoint:difficultyCp,status:"submitted",vendorTaskId:null}});
   process.env.SEO_VERIFIED_PRICING_JSON="{}";
   const recovered=checkpointTaskRow;
   const {resumeBatch}=require("../resume-batch.ts");
   const realFetch=global.fetch;
   global.fetch=async()=>{calls++;throw new Error("must not purchase");};
   try {await resumeBatch({limit:5,passes:5});}finally{global.fetch=realFetch;}
   assert.equal((await client.seoTask.findUnique({where:{id:recovered.id}})).status,"completed");
   const identityOnly=tasks.find(t=>t.operation==="kw_difficulty"&&t.id!==checkpointTaskRow.id);
   await client.seoTask.update({where:{id:identityOnly.id},data:{status:"submitted",vendorTaskId:"live-without-checkpoint"}});
   const uncertain=await claimTask("owner",identityOnly.id);
   await executeTask(uncertain,{post:async()=>{calls++;throw new Error("must not purchase");}});
   const uncertainRow=await client.seoTask.findUnique({where:{id:identityOnly.id}});
   assert.equal(uncertainRow.status,"uncertain");assert.ok(uncertainRow.reservedKrw>0);assert.equal(calls,0);
   process.env.SEO_VERIFIED_PRICING_JSON=JSON.stringify({kw_ads:{usdPerUnit:0.001,verifiedAt:new Date(Date.now()-1000).toISOString(),markets:["ko-KR"]}});
   // 광고 지표는 한 묶음뿐이고 앞 테스트가 이미 완료했다 — 해석 실패 사례용으로 같은 형식의 작은 작업을 하나 더 만든다.
   const adsDone=tasks.find(t=>t.operation==="kw_ads"), adsInput=adsDone.frozenInput;
   const badAds=await client.seoTask.create({data:{auditId:audit.id,ownerId:"owner",operation:"kw_ads",itemKey:"2410:1",runKey:adsDone.runKey,reservedKrw:0,
     frozenInput:{...adsInput,keywordIds:adsInput.keywordIds.slice(0,2),keywords:adsInput.keywords.slice(0,2),units:2,batchIndex:1}}});
   const badClaim=await claimTask("owner",badAds.id);
   await executeTask(badClaim,{post:async(path,body,ctx)=>{
     calls++;
     const response={status_code:20000,tasks:[{id:"invalid-result",status_code:20000,result:[{keyword:badAds.frozenInput.keywords[0],cpc:2,search_volume:10,competition:"HIGH",currency:"KRW",
       monthly_searches:Array.from({length:49},(_,i)=>({year:2020+Math.floor(i/12),month:i%12+1,search_volume:1}))}]}]};
     await ctx.onTask("invalid-result",3,response);return response;
   }});
   const badRow=await client.seoTask.findUnique({where:{id:badAds.id}});
   assert.equal(badRow.status,"uncertain");assert.equal(badRow.costKrw,3);assert.ok(badRow.reservedKrw>0);
   // 앞선 uncertain(identityOnly, 원장 기록 없음)은 다음 예산 검사가 예약금을 '청구된 것'으로 원장에 확정한다(6-10, 영구 점유 방지).
   const booked=await client.seoTask.findUnique({where:{id:identityOnly.id}});
   assert.equal(booked.reservedKrw,0);assert.equal(booked.costKrw,uncertainRow.reservedKrw);
   assert.equal(await client.costLedger.count({where:{ownerId:"owner",kind:"seo"}}),3);
  });
  await t.test("cron finishes interrupted metric reservation scheduling without a paid call",async()=>{
   const pendingAudit=await client.seoAudit.create({data:{domainId:domain.id,market:"ko-KR",scope:"research",runKey:"schedule-crash",configHash:"test",frozenConfig:config}});
   const {resumeBatch}=require("../resume-batch.ts");
   const realFetch=global.fetch;let calls=0;
   global.fetch=async()=>{calls++;throw new Error("must not purchase");};
   try {await resumeBatch({limit:5,passes:5});}finally{global.fetch=realFetch;}
   const row=await client.seoAudit.findUnique({where:{id:pendingAudit.id}});
   assert.equal(row.frozenConfig.metricScheduling,"scheduled");
   // 유료 지표 3개 + 네이버 검색량 1개(발견 키워드가 없어 건너뜀)
   const scheduled=await client.seoTask.findMany({where:{auditId:row.id}});
   assert.equal(scheduled.length,4);
   assert.deepEqual(scheduled.filter(t=>t.operation==="naver_volume").map(t=>[t.status,t.reservedKrw]),[["skipped",0]]);
   assert.equal(calls,0);
  });
  await t.test("cron expires inactive metric plans without buying; protected work retains holds", async () => {
   const old = new Date(Date.now()-2*86400000);
   const {resumeBatch}=require("../resume-batch.ts");
   for (const state of ["waiting", "scheduled"]) {
    const row=await client.seoAudit.create({data:{domainId:domain.id,market:"ko-KR",scope:"research",runKey:`expiry-${state}`,configHash:"expiry",
      frozenConfig:{...config,metricScheduling:state},createdAt:old}});
    await client.seoTask.createMany({data:[
      {auditId:row.id,ownerId:"owner",operation:"labs_ranked",itemKey:"base",runKey:row.runKey,frozenInput:{},status:"completed",createdAt:old,updatedAt:old},
      ...(state==="scheduled"?[{auditId:row.id,ownerId:"owner",operation:"kw_ads",itemKey:"pending",runKey:row.runKey,frozenInput:{},reservedKrw:12,createdAt:old,updatedAt:old}]:[]),
    ]});
    const originalFetch=global.fetch; let calls=0;
    global.fetch=async()=>{calls++;throw new Error("must not purchase");};
    try {await resumeBatch({limit:100,passes:5});}finally{global.fetch=originalFetch;}
    const saved=await client.seoAudit.findUnique({where:{id:row.id}});
    assert.equal(saved.frozenConfig.metricScheduling,"expired");assert.equal(saved.status,"partial");assert.ok(saved.completedAt);
    assert.equal((await client.seoTask.aggregate({where:{auditId:row.id},_sum:{reservedKrw:true}}))._sum.reservedKrw,0);
    await scheduleMetricTasks("owner",row.id);
    assert.equal(await client.seoTask.count({where:{auditId:row.id}}),state==="scheduled"?2:1);
    assert.equal(calls,0);
   }
   const {expireAbandonedAudit}=require("../reservations.ts");
   for(const guard of [{status:"submitted"},{status:"uncertain",updatedAt:new Date()},{status:"claimed",leaseUntil:new Date(Date.now()+60000)},
     {vendorTaskId:"protected-live"},{costKrw:2},{resultCheckpoint:cp},{updatedAt:new Date()}]) {
    const row=await client.seoAudit.create({data:{domainId:domain.id,market:"ko-KR",scope:"research",runKey:crypto.randomUUID(),configHash:"protected",
      frozenConfig:{...config,metricScheduling:"scheduled"},createdAt:old}});
    const pending=await client.seoTask.create({data:{auditId:row.id,ownerId:"owner",operation:"kw_ads",itemKey:"pending",runKey:row.runKey,
      frozenInput:{},reservedKrw:12,createdAt:old,updatedAt:old,...guard}});
    await client.$transaction(async tx=>{await lockOwner(tx,"owner");await expireAbandonedAudit(tx,"owner",domain.id,row.id);});
    assert.equal((await client.seoAudit.findUnique({where:{id:row.id}})).status,"pending");
    assert.equal((await client.seoTask.findUnique({where:{id:pending.id}})).reservedKrw,12);
   }
  });
  await t.test("stale uncertain charges do not strand pending reservations in cron",async()=>{
   const {resumeBatch}=require("../resume-batch.ts");
   const old=new Date(Date.now()-2*86400000);
   // 앞 테스트가 남긴 미확정 예약금을 먼저 확정해 둔다(이 테스트는 자기 행의 확정분만 센다).
   await require("../../visibility/uncertain-sweep.ts").settleUncertainForAllOwners();
   for(const completed of [false,true]) {
    const row=await client.seoAudit.create({data:{domainId:domain.id,market:"ko-KR",scope:"research",runKey:crypto.randomUUID(),configHash:"uncertain-expiry",
      frozenConfig:{...config,metricScheduling:"scheduled"},createdAt:old}});
    const uncertain=await client.seoTask.create({data:{auditId:row.id,ownerId:"owner",operation:"kw_ads",itemKey:"uncertain",runKey:row.runKey,
      frozenInput:{},status:"uncertain",costKrw:3,reservedKrw:12,createdAt:old,updatedAt:old}});
    const pending=await client.seoTask.create({data:{auditId:row.id,ownerId:"owner",operation:"kw_demand",itemKey:"pending",runKey:row.runKey,
      frozenInput:{},reservedKrw:12,createdAt:old,updatedAt:old}});
    if(completed) await client.seoTask.create({data:{auditId:row.id,ownerId:"owner",operation:"labs_ranked",itemKey:"done",runKey:row.runKey,
      frozenInput:{},status:"completed",createdAt:old,updatedAt:old}});
    const ledger=await client.costLedger.findMany({where:{ownerId:"owner",kind:"seo"},orderBy:{id:"asc"}});
    const originalFetch=global.fetch;let calls=0;
    global.fetch=async()=>{calls++;throw new Error("must not purchase");};
    try {await resumeBatch({limit:100,passes:5});}finally{global.fetch=originalFetch;}
    assert.equal((await client.seoAudit.findUnique({where:{id:row.id}})).status,completed?"partial":"failed");
    const held=await client.seoTask.findUnique({where:{id:uncertain.id}});
    // 미확정 예약금은 크론이 원장에 확정하고(상태·사유 유지) 더는 예약으로 잡지 않는다(6-10). updatedAt은 그대로라 버려진 감사 판정은 그대로 진행된다.
    assert.equal(held.status,"uncertain");assert.equal(held.costKrw,12);assert.equal(held.reservedKrw,0);assert.equal(held.updatedAt.getTime(),old.getTime());
    const released=await client.seoTask.findUnique({where:{id:pending.id}});
    assert.equal(released.status,"failed");assert.equal(released.reservedKrw,0);
    const after=await client.costLedger.findMany({where:{ownerId:"owner",kind:"seo"},orderBy:{id:"asc"}});
    assert.deepEqual(after.filter(e=>ledger.some(l=>l.id===e.id)),ledger);
    assert.deepEqual(after.filter(e=>!ledger.some(l=>l.id===e.id)).map(e=>e.krw),[12]);
    assert.equal((await client.seoAudit.findUnique({where:{id:row.id}})).costKrw,12);
    assert.equal(calls,0);
   }
  });
  await t.test("latest per keyword prevents metric and ranking starvation before limits",async()=>{
   const {readStructuredInput}=require("../../consulting/structured-input.ts");
   const d=await client.domain.create({data:{ownerId:"owner",url:"starvation.example",market:"ko-KR"}});
   try {
    const at=new Date(Date.now()-1000);
    const a=await client.seoAudit.create({data:{domainId:d.id,market:"ko-KR",scope:"research",runKey:"starvation",configHash:"starvation",frozenConfig:{},createdAt:at}});
    const keys=[];
    for(const keyword of ["busy","scarce"]) keys.push(await client.seoKeyword.create({data:{domainId:d.id,keyword,normalizedKeyword:keyword,engine:"google"}}));
    await client.seoTask.createMany({data:Array.from({length:152},(_,i)=>{
     const k=keys[i===151?1:0];
     return {id:`starvation-${String(i).padStart(3,"0")}`,auditId:a.id,ownerId:"owner",operation:"kw_difficulty",itemKey:String(i),runKey:a.runKey,status:"completed",
      frozenInput:{location:2410,market:"ko-KR",keywordIds:[k.id],keywords:[k.keyword]},
      resultCheckpoint:checkpointSchema.parse({observedAt:at.toISOString(),difficulties:[{keyword:k.keyword,difficulty:i===151?30:i===0?10:20}]})};
    })});
    await client.seoRanking.createMany({data:Array.from({length:502},(_,i)=>({domainId:d.id,auditId:a.id,keywordId:keys[i===501?1:0].id,
      market:"ko-KR",engine:"google",source:"serp",device:`device${i}`,status:"ranked",rank:i===501?7:2,capturedAt:new Date(at.getTime()-i*1000)}))});
    const snapshot={market:"ko-KR",range:{to:new Date().toISOString()},selection:[],evidence:[],limitations:[]};
    const result=await client.$transaction(tx=>readStructuredInput(tx,"owner",d.id,snapshot));
    assert.equal(result.keywords.find(k=>k.keyword==="busy").difficulty,10);
    const scarce=result.keywords.find(k=>k.keyword==="scarce");
    assert.equal(scarce.difficulty,30);assert.equal(scarce.rank,7);assert.equal(scarce.status,"partial");
   } finally {await client.domain.delete({where:{id:d.id}});}
  });
  await t.test("monthly demand batches retain all twelve months beyond the former task limit",async()=>{
   const {readStructuredInput}=require("../../consulting/structured-input.ts");
   const d=await client.domain.create({data:{ownerId:"owner",url:"monthly-demand.example",market:"ko-KR"}});
   try {
    const to=new Date("2026-10-20T00:00:00.000Z"), at=new Date("2026-10-01T00:00:00.000Z");
    const a=await client.seoAudit.create({data:{domainId:d.id,market:"ko-KR",scope:"research",runKey:"monthly",configHash:"monthly",frozenConfig:{},createdAt:at}});
    const keys=[];
    for(let i=0;i<13;i++)keys.push(await client.seoKeyword.create({data:{domainId:d.id,keyword:`monthly${i}`,normalizedKeyword:`monthly${i}`,engine:"google"}}));
    for(const k of keys)for(let i=0;i<12;i++) {
     const month=new Date(Date.UTC(2025,9+i,1));
     const year=month.getUTCFullYear(), m=month.getUTCMonth()+1;
     await client.seoTask.create({data:{auditId:a.id,ownerId:"owner",operation:"kw_demand",itemKey:`${k.id}:${i}`,runKey:a.runKey,
      status:i%2?"completed":"partial",
      frozenInput:{location:2410,market:"ko-KR",keywordIds:[k.id],keywords:[k.keyword],targetPeriod:{fromYear:year,fromMonth:m,toYear:year,toMonth:m}},
      resultCheckpoint:checkpointSchema.parse({observedAt:at.toISOString(),demandPoints:[{keyword:k.keyword,location:2410,year,month:m,volume:i}]})}});
     await client.seoDemandPoint.create({data:{domainId:d.id,keywordId:k.id,auditId:a.id,market:"ko-KR",location:2410,year,month:m,volume:i}});
    }
    const snapshot={market:"ko-KR",range:{to:to.toISOString()},selection:[],evidence:[],limitations:[]};
    const result=await client.$transaction(tx=>readStructuredInput(tx,"owner",d.id,snapshot));
    assert.equal(result.demand.length,156);
    for(const k of keys)assert.equal(result.demand.filter(p=>p.keywordId===k.id).length,12);
    assert.deepEqual(snapshot.limitations,[]);
   } finally {await client.domain.delete({where:{id:d.id}});}
  });
  await t.test("FK uniqueness and cascade protect stored demand lifecycle",async()=>{
   const point=await client.seoDemandPoint.findFirst({where:{domainId:domain.id}});
   await assert.rejects(client.seoDemandPoint.create({data:{...point,id:"duplicate"}}));
   await assert.rejects(client.seoDemandPoint.create({data:{...point,id:"bad-fk",keywordId:"absent"}}));
   await client.domain.delete({where:{id:domain.id}});
   assert.equal(await client.seoDemandPoint.count({where:{domainId:domain.id}}),0);
   // 원장은 도메인 삭제와 무관하게 남는다(앞 테스트의 청구 2건 + 미확정 확정분 4건).
   assert.equal(await client.costLedger.count({where:{ownerId:"owner",kind:"seo"}}),6);
  });
  await t.test("씨앗 진단: 지표 예약은 이번 발견 결과만, 띄어쓰기 변형은 하나만(Labs 무관 키워드 제외)",async()=>{
   const d=await client.domain.create({data:{ownerId:"owner",url:"seed.example",market:"ko-KR"}});
   const seeded={...config,host:"seed.example",keywords:["근저당확인"]};
   const a=await client.seoAudit.create({data:{domainId:d.id,market:"ko-KR",scope:"full",runKey:"seeded",configHash:"seeded",frozenConfig:seeded}});
   const metric=(keyword,searchVolume)=>({keyword,engine:"google",searchVolume,volumeScale:null,volumePeriod:null,competition:null,competitionRaw:null});
   await client.seoTask.create({data:{auditId:a.id,ownerId:"owner",operation:"keywords_for_site",itemKey:"-",runKey:a.runKey,status:"completed",
     frozenInput:{host:"seed.example",market:"ko-KR",keywords:["근저당확인"]},resultCheckpoint:{metrics:[metric("근저당확인",320),metric("근저당 확인",320),metric("전세계약주의사항",170)],observations:[],crawledPages:null}}});
   for(const [keyword,searchVolume] of [["근저당확인",320],["근저당 확인",320],["전세계약주의사항",170],["ai 이미지 생성",9000]])
    await client.seoKeyword.create({data:{domainId:d.id,keyword,normalizedKeyword:keyword,engine:"google",searchVolume,lastAuditId:a.id}});
   await scheduleMetricTasks("owner",a.id);
   const planned=await client.seoTask.findMany({where:{auditId:a.id,operation:{in:["kw_difficulty","kw_demand","kw_ads"]}}});
   assert.equal(planned.length,3);
   for(const task of planned)assert.deepEqual([...task.frozenInput.keywords].sort(),["근저당확인","전세계약주의사항"].sort());
  });
  await t.test("지표 예약 상한 50개: 띄어쓰기 변형이 상위를 채워도 서로 다른 키워드로 상한을 채운다",async()=>{
   const d=await client.domain.create({data:{ownerId:"owner",url:"pool.example",market:"ko-KR"}});
   const a=await client.seoAudit.create({data:{domainId:d.id,market:"ko-KR",scope:"research",runKey:"pool",configHash:"pool",frozenConfig:{...config,host:"pool.example"}}});
   // 검색량 상위 40행은 '전세 확인'의 띄어쓰기 변형 20쌍, 그 아래 서로 다른 키워드 60개
   for(let i=0;i<20;i++)for(const keyword of [`전세확인${i}`,`전세 확인${i}`])
    await client.seoKeyword.create({data:{domainId:d.id,keyword,normalizedKeyword:keyword,engine:"google",searchVolume:10000-i,lastAuditId:a.id}}); // 쌍마다 같은 검색량
   for(let i=0;i<60;i++)await client.seoKeyword.create({data:{domainId:d.id,keyword:`distinct${i}`,normalizedKeyword:`distinct${i}`,engine:"google",searchVolume:100-i,lastAuditId:a.id}});
   await scheduleMetricTasks("owner",a.id);
   const planned=await client.seoTask.findMany({where:{auditId:a.id,operation:"kw_ads"}});
   const chosen=planned.flatMap(t=>t.frozenInput.keywords);
   assert.equal(chosen.length,50);
   assert.equal(new Set(chosen.map(k=>k.replace(/\s+/g,""))).size,50);
   assert.equal(chosen.filter(k=>k.startsWith("전세")).length,20);
  });
  await t.test("검색량이 다르면 띄어쓰기만 달라도 다른 검색어로 둘 다 예약한다(nowhere / now here)",async()=>{
   const d=await client.domain.create({data:{ownerId:"owner",url:"space.example",market:"ko-KR"}});
   const a=await client.seoAudit.create({data:{domainId:d.id,market:"ko-KR",scope:"research",runKey:"space",configHash:"space",frozenConfig:{...config,host:"space.example"}}});
   for(const [keyword,searchVolume] of [["nowhere",1000],["now here",10],["other",5]])
    await client.seoKeyword.create({data:{domainId:d.id,keyword,normalizedKeyword:keyword,engine:"google",searchVolume,lastAuditId:a.id}});
   await scheduleMetricTasks("owner",a.id);
   const [ads]=await client.seoTask.findMany({where:{auditId:a.id,operation:"kw_ads"}});
   assert.deepEqual(ads.frozenInput.keywords,["nowhere","now here","other"]);
  });
  await t.test("작업 고르기: 결과를 기다리는 작업이 계속 다시 뽑혀 안 보낸 작업이 굶지 않는다(11-27 운영 재현)",async()=>{
   const {nextTasks}=require("../audit.ts");
   const d=await client.domain.create({data:{ownerId:"owner",url:"starve.example",market:"ko-KR"}});
   const a=await client.seoAudit.create({data:{domainId:d.id,market:"ko-KR",scope:"full",runKey:"starve",configHash:"starve",frozenConfig:{}}});
   const born=new Date(Date.now()-20*60000);
   const ids={};
   for(let i=0;i<10;i++){
    const sent=i<8;
    const task=await client.seoTask.create({data:{auditId:a.id,ownerId:"owner",operation:"serp_google",itemKey:`k${i}:google`,runKey:a.runKey,
     status:sent?"submitted":"pending",vendorTaskId:sent?`vendor-${i}`:null,frozenInput:{},
     // 생성 시각이 같으면 순서가 정해지지 않는다(운영에선 보낸 작업이 먼저 나왔다) — 안 보낸 쪽을 1ms 늦춰 옛 정렬의 결함을 항상 드러낸다
     createdAt:sent?born:new Date(born.getTime()+1)}});
    ids[task.id]=sent?"sent":"unsent";
   }
   // 운영과 같은 순서: 결과 대기 작업은 계속 다시 집혀 updated_at이 갱신되고, 안 보낸 2개는 생성 시각 그대로
   // 시각은 Prisma로 쓴다(앱과 같은 UTC). raw SQL now()는 시간대 없는 칸에 로컬 시각으로 들어가 9시간 어긋났다.
   await client.seoTask.updateMany({where:{auditId:a.id,vendorTaskId:null},data:{updatedAt:born}});
   await client.seoTask.updateMany({where:{auditId:a.id,vendorTaskId:{not:null}},data:{updatedAt:new Date(Date.now()-60000)}});
   const picked=await nextTasks("owner",a.id,false);
   assert.deepEqual(picked.map(p=>ids[p.id]),["sent","unsent"]); // 수거 한 자리 + 제출 한 자리
   // 크론(collectOnly)은 여전히 이미 보낸 작업만
   const collect=await nextTasks("owner",a.id,true);
   assert.deepEqual(collect.map(p=>ids[p.id]),["sent","sent"]);
   // 순환: 실제 claim→결과 대기 해제(releaseClaim)를 거치면 updatedAt이 갱신돼 다음엔 다른 작업이 뽑힌다(codex MED — 전제 자체를 검증)
   const {claimTasks,releaseClaim}=require("../tasks.ts");
   const seen=new Set();
   for(let round=0;round<4;round++){
    const batch=await nextTasks("owner",a.id,true);
    assert.equal(batch.length,2);
    for(const p of batch){assert.ok(!seen.has(p.id),`라운드 ${round}에 같은 작업 재선택`);seen.add(p.id);}
    for(const claim of await claimTasks("owner",batch.map(p=>p.id)))await releaseClaim(claim);
   }
   assert.equal(seen.size,8);
  });
  await t.test("작업 고르기: 예산에 막혀 오래 남은 미전송 작업이 결과 수거 자리를 뺏지 않고, 결과만 저장된 작업은 수거로 분류(codex 2차)",async()=>{
   const {nextTasks}=require("../audit.ts");
   const d=await client.domain.create({data:{ownerId:"owner",url:"refused.example",market:"ko-KR"}});
   const a=await client.seoAudit.create({data:{domainId:d.id,market:"ko-KR",scope:"full",runKey:"refused",configHash:"refused",frozenConfig:{}}});
   const old=new Date(Date.now()-3600000), recent=new Date(Date.now()-60000);
   const make=(itemKey,data)=>client.seoTask.create({data:{auditId:a.id,ownerId:"owner",operation:"serp_google",itemKey,runKey:a.runKey,frozenInput:{},...data}});
   const u1=await make("u1",{status:"pending"}),u2=await make("u2",{status:"pending"});
   const s1=await make("s1",{status:"submitted",vendorTaskId:"refused-v1"});
   const c1=await make("c1",{status:"submitted",resultCheckpoint:{metrics:[],observations:[],crawledPages:null}});
   await client.seoTask.updateMany({where:{id:{in:[u1.id,u2.id]}},data:{updatedAt:old}});
   await client.seoTask.updateMany({where:{id:{in:[s1.id,c1.id]}},data:{updatedAt:recent}});
   const picked=(await nextTasks("owner",a.id,false)).map(p=>p.id);
   assert.equal(picked.length,2);
   assert.equal(picked.filter(id=>[s1.id,c1.id].includes(id)).length,1,"수거 한 자리 보장");
   assert.equal(picked.filter(id=>[u1.id,u2.id].includes(id)).length,1);
   const collect=(await nextTasks("owner",a.id,true)).map(p=>p.id).sort();
   assert.deepEqual(collect,[s1.id,c1.id].sort(),"결과만 저장된 작업도 수거(무과금)로 분류");
  });
 } finally {
  if(oldPrices===undefined)delete process.env.SEO_VERIFIED_PRICING_JSON;else process.env.SEO_VERIFIED_PRICING_JSON=oldPrices;
  if(client)await client.$disconnect();if(server)await server.stop();await db.close();
 }
});
