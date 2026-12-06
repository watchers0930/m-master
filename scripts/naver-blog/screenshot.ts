// scripts/naver-blog/screenshot.ts — 실패 진단용 스크린샷 (원본 publish-naver-blog.ts에서 이동)
import * as fs from 'fs';
import * as path from 'path';
import type { Page } from 'playwright';
import { SCREENSHOT_DIR, SCREENSHOT_RETENTION_MS } from './config';

// ---------------------------------------------------------------------------
// 스크린샷 유틸
// ---------------------------------------------------------------------------
export async function takeScreenshot(page: Page, name: string): Promise<void> {
  try {
    if (!fs.existsSync(SCREENSHOT_DIR)) fs.mkdirSync(SCREENSHOT_DIR, { recursive: true, mode: 0o700 });
    const filepath = path.join(SCREENSHOT_DIR, `${name}-${Date.now()}.png`);
    await page.screenshot({ path: filepath, fullPage: false, timeout: 10_000 });
    console.log(`[스크린샷] ${filepath}`);
  } catch (err) {
    // 진단 보조 기능 — 실패해도 본 흐름(fail 보고)을 막지 않는다.
    console.warn(`[스크린샷] 실패: ${err instanceof Error ? err.message : err}`);
  }
}

/**
 * dry-run 점검용: 에디터를 위에서부터 스크롤하며 여러 장 찍는다(러너 로컬에만, 본문은 로그에 남기지 않음 — 공개 저장소).
 * 발행 직전 한 장으로는 본문 전체를 확인할 수 없었다(12-06). 가장 긴 스크롤 영역을 찾아 화면 높이만큼씩 내린다. 최대 20장.
 */
export async function takeScrollScreenshots(page: Page, name: string): Promise<void> {
  try {
    const frame = page.frame({ name: 'mainFrame' }) ?? page.mainFrame();
    const steps = await frame.evaluate(() => {
      const all = [document.scrollingElement, ...Array.from(document.querySelectorAll('*'))].filter((e): e is Element => !!e);
      const target = all.filter(e => e.scrollHeight - e.clientHeight > 50).sort((x, y) => y.scrollHeight - x.scrollHeight)[0];
      if (!target) return 0;
      target.setAttribute('data-dryrun-scroll', '1');
      return Math.min(20, Math.ceil(target.scrollHeight / Math.max(200, target.clientHeight - 80)));
    });
    for (let i = 0; i < Math.max(1, steps); i++) {
      await frame.evaluate((step) => {
        const t = document.querySelector('[data-dryrun-scroll]');
        if (t) t.scrollTop = step * Math.max(200, t.clientHeight - 80);
      }, i);
      await page.waitForTimeout(300);
      await takeScreenshot(page, `${name}-${String(i).padStart(2, '0')}`);
    }
  } catch (err) {
    console.warn(`[스크린샷] 스크롤 촬영 실패: ${err instanceof Error ? err.message : err}`);
  }
}

/** 보관 기간이 지난 스크린샷 정리(러너 디스크에 무기한 누적 방지). */
export function pruneScreenshots(now = Date.now()): void {
  try {
    if (!fs.existsSync(SCREENSHOT_DIR)) return;
    for (const name of fs.readdirSync(SCREENSHOT_DIR)) {
      if (!name.endsWith('.png')) continue;
      const file = path.join(SCREENSHOT_DIR, name);
      if (now - fs.statSync(file).mtimeMs > SCREENSHOT_RETENTION_MS) fs.unlinkSync(file);
    }
  } catch { /* 정리 실패는 무시 */ }
}
