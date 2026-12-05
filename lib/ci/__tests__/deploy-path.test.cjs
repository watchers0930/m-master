/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
/* global require, __dirname */
// 12-05: push 한 번에 Vercel Git 자동 배포와 Actions 배포가 둘 다 돌았고, alias 단계는 합친 로그의 마지막 주소
// (운영 도메인)를 잡아 아무 일도 하지 않았다. 운영 배포 경로는 Actions 하나, 배포 주소는 stdout 에서만 받는다.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../../..');

test('production 브랜치의 Git 자동 배포는 꺼져 있다(배포 경로는 Actions 하나)',()=>{
 const config=JSON.parse(fs.readFileSync(path.join(root,'vercel.json'),'utf8'));
 assert.equal(config.git?.deploymentEnabled?.production,false);
});

test('배포 주소는 vercel deploy 의 stdout 에서만 받고, 운영 도메인이면 실패한다',()=>{
 const yml=fs.readFileSync(path.join(root,'.github/workflows/deploy.yml'),'utf8');
 assert.ok(!/vercel deploy[\s\S]*?2>&1/.test(yml),'stderr 를 합치면 진행 로그의 Aliased 주소가 섞인다');
 assert.match(yml,/--yes 2>\/tmp\/vercel-production\.log \| tail -n 1/);
 assert.match(yml,/"\$DEPLOYMENT_URL" = "https:\/\/\$PRODUCTION_ALIAS"/);
});
