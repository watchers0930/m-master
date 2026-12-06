#!/usr/bin/env npx tsx
// scripts/naver-login-setup.ts — 네이버 수동 로그인 → storageState 세션 저장
//
// 1회성 실행: npx tsx scripts/naver-login-setup.ts
// 브라우저가 열리면 수동으로 네이버 로그인 → 완료되면 세션 자동 저장

import { chromium } from 'playwright';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const STATE_PATH = path.join(os.homedir(), '.naver-blog-state.json');

async function main(): Promise<void> {
  console.log('=== 네이버 로그인 설정 ===');
  console.log(`세션 저장 경로: ${STATE_PATH}`);

  const browser = await chromium.launch({
    headless: false,
    args: [
      '--disable-blink-features=AutomationControlled',
      '--no-sandbox',
    ],
    ignoreDefaultArgs: ['--enable-automation'],
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    locale: 'ko-KR',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  });

  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => false });
  });

  const page = await context.newPage();
  await page.goto('https://nid.naver.com/nidlogin.login', { waitUntil: 'domcontentloaded' });
  // '로그인 상태 유지'를 미리 켠다 — 꺼져 있으면 세션 쿠키가 브라우저 종료와 함께 사라져 자동 발행이 매번 ID/PW 로그인으로
  // 떨어지고, 네이버 자동화 차단(bvsd)에 막힌다(12-06 dry-run 실측). 화면에서 직접 끌 수는 있다.
  await page.evaluate(() => {
    const keep = document.querySelector('#loginStay') as HTMLInputElement | null;
    if (keep && !keep.checked) keep.click();
  }).catch(() => {});

  console.log('\n────────────────────────────────────');
  console.log('브라우저에서 네이버에 로그인해 주세요.');
  console.log('로그인 완료되면 자동으로 세션을 저장합니다.');
  console.log('────────────────────────────────────\n');

  // 로그인 완료 대기 (최대 5분)
  const timeout = 5 * 60 * 1000;
  const start = Date.now();
  let loggedIn = false;

  while (Date.now() - start < timeout) {
    await page.waitForTimeout(3000);

    try {
      const url = page.url();

      // 로그인/CAPTCHA 페이지에 있으면 대기
      if (url.includes('nidlogin') || url.includes('captcha') || url.includes('deviceConfirm')) {
        continue;
      }

      // 로그인 페이지를 벗어남 → 세션 쿠키 확인
      if (url.includes('naver.com')) {
        const cookies = await context.cookies();
        const hasSession = cookies.some((c) => c.name === 'NID_AUT' || c.name === 'NID_SES');
        if (hasSession) {
          loggedIn = true;
          break;
        }
      }
    } catch {
      // 페이지 이동 중 에러 무시
    }
  }

  if (loggedIn) {
    // storageState 저장
    // 세션은 이 파일 한 곳에만 둔다(본인만 읽기). 쿠키 평문 사본은 만들지 않는다 — 작업자는 이 파일을 직접 읽는다.
    await context.storageState({ path: STATE_PATH });
    fs.chmodSync(STATE_PATH, 0o600);
    console.log(`\n✅ 로그인 성공! 세션이 저장되었습니다.`);
    console.log(`   파일: ${STATE_PATH}`);
    console.log('\n   이제 GitHub Actions 자동발행이 이 세션을 사용합니다.');
    // 로그인 쿠키가 '브라우저 종료 시 삭제' 종류면 작업자가 새 브라우저를 열 때 이미 만료돼 있다.
    const auth = (await context.cookies()).find(c => c.name === 'NID_AUT');
    if (!auth || auth.expires <= 0) {
      console.warn('\n⚠️ 로그인 상태 유지가 꺼진 세션입니다 — 네이버 쪽에서 일찍 만료될 수 있습니다(12-06 저장 세션이 이 상태로 만료됨). \'로그인 상태 유지\'를 켜고 다시 실행하는 것을 권장합니다.');
    } else {
      console.log(`   로그인 유지 만료: ${new Date(auth.expires * 1000).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}`);
    }
  } else {
    console.error('\n❌ 5분 내 로그인이 완료되지 않았습니다.');
    console.error('   다시 실행해 주세요: npx tsx scripts/naver-login-setup.ts');
  }

  await browser.close();
}

main().catch((err) => {
  console.error('오류:', err);
  process.exit(1);
});
