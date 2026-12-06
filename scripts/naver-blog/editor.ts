// scripts/naver-blog/editor.ts — SE 에디터 팝업·제목·구분선·푸터·태그 (원본에서 이동, 동작 동일)
import type { Page } from 'playwright';
import { focusTextEnd } from './editor-format';
import { CANCEL_BUTTON, EDITOR_SNAPSHOT_SCRIPT, SAFE_BUTTON_WORDS, buttonTextPattern, isEmptyEditor, type EditorSnapshot } from './popup-choice';

// ---------------------------------------------------------------------------
// SE 에디터: 자동 저장 복구 팝업 처리
// ---------------------------------------------------------------------------
export async function dismissDraftRecoveryPopup(page: Page): Promise<void> {
  const frame = page.frame('mainFrame');
  if (!frame) return;

  const hasPopup = await frame
    .locator('.se-popup-alert-confirm.blog-se-alert, [data-name*="se-popup-alert"], .se-popup-dim')
    .first()
    .isVisible({ timeout: 3000 })
    .catch(() => false);
  if (!hasPopup) return;

  const popupText = await frame
    .locator('.se-popup-alert-confirm.blog-se-alert, [data-name*="se-popup-alert"]')
    .first()
    .innerText({ timeout: 1000 })
    .catch(() => '');
  console.log(`[팝업] 에디터 알림 감지: ${popupText.replace(/\s+/g, ' ').trim() || '내용 없음'}`);

  // 취소 버튼(클래스, 12-06 실측) → 글자 전체가 정확히 취소·닫기·새 글인 button 순서로만 누른다. '확인'은 누르지 않는다.
  // 닫힌 뒤 에디터가 정말 비었는지는 assertEditorEmpty 가 따로 확인한다(popup-choice.ts).
  const popup = frame.locator('.se-popup-alert-confirm.blog-se-alert, [data-name*="se-popup-alert"]').first();
  const tryClick = async (button: ReturnType<typeof popup.locator>) =>
    (await button.count().catch(() => 0)) > 0 && (await button.click({ timeout: 2000 }).then(() => true, () => false));
  let clicked = await tryClick(popup.locator(CANCEL_BUTTON).first());
  for (const word of SAFE_BUTTON_WORDS) {
    if (clicked) break;
    clicked = await tryClick(popup.locator('button').filter({ hasText: buttonTextPattern(word) }).first());
  }

  if (!clicked) {
    await page.keyboard.press('Escape').catch(() => {});
  }

  await page.waitForTimeout(1000);

  const stillVisible = await frame
    .locator('.se-popup-dim, .se-popup-alert-confirm.blog-se-alert, [data-name*="se-popup-alert"]')
    .first()
    .isVisible({ timeout: 1000 })
    .catch(() => false);

  if (stillVisible) {
    await frame.evaluate(() => {
      document
        .querySelectorAll('.se-popup-dim, .se-popup-alert-confirm.blog-se-alert, [data-name*="se-popup-alert"]')
        .forEach((el) => el.remove());
    }).catch(() => {});
    await page.waitForTimeout(300);
    console.log('[팝업] 닫기 실패 레이어 강제 제거');
    return;
  }

  console.log('[팝업] 에디터 알림 닫음');
}

/** 입력 직전 사후 조건: 에디터가 빈 새 글이 아니면(이어쓰기·남은 내용·팝업 미처리) 게시하지 않는다(not_posted:editor_error). */
export async function assertEditorEmpty(page: Page): Promise<void> {
  const frame = page.frame('mainFrame');
  const snap = frame ? await frame.evaluate<EditorSnapshot>(EDITOR_SNAPSHOT_SCRIPT).catch(() => null) : null;
  if (!snap || !isEmptyEditor(snap))
    throw new Error(`[에디터] 빈 새 글이 아님(제목 ${snap?.title ? '있음' : snap ? '없음' : '확인 불가'}, 구성요소 ${snap?.kinds.join(',') ?? '?'}) — 게시하지 않음`);
}

// ---------------------------------------------------------------------------
// 에디터: 제목 입력
// ---------------------------------------------------------------------------
export async function fillTitle(page: Page, title: string): Promise<void> {
  const fl = page.frameLocator('iframe[name="mainFrame"]');
  await dismissDraftRecoveryPopup(page);
  await assertEditorEmpty(page); // 팝업을 닫은 직후·입력 직전에 한 번 더(사이에 다른 처리 없음)
  await fl.locator('.se-section-documentTitle').click();
  await page.waitForTimeout(500);
  await page.keyboard.type(title, { delay: 30 });
  await page.waitForTimeout(300);
  // 사후 조건: 제목 칸에 정확히 이 제목만 있어야 한다 — 확인 뒤 클릭·입력 사이에 예전 제목이 복구돼 이어 붙은 경우를 잡는다(codex 4차 MED).
  const typed = await page.frame('mainFrame')?.evaluate<EditorSnapshot>(EDITOR_SNAPSHOT_SCRIPT).catch(() => null);
  const norm = (v: string) => v.replace(/[\u200B\uFEFF\s]/g, '');
  if (!typed || typed.title !== norm(title))
    throw new Error('[에디터] 제목이 입력한 값과 다름(이어쓰기 복구 가능성) — 게시하지 않음');
  console.log(`[제목] "${title.substring(0, 40)}..." 입력 완료`);
}

// ---------------------------------------------------------------------------
// SE 에디터: 태그 입력 (발행 설정 다이얼로그의 태그 필드에 삽입)
// ---------------------------------------------------------------------------
export async function insertTags(page: Page, tags: string[], keywords: string[]): Promise<void> {
  // 본문에서 추출한 태그 + content keywords 합치고 중복 제거
  const allTags = [...new Set([
    ...tags.map(t => t.replace(/^#/, '').trim()),
    ...keywords.map(k => k.trim()),
  ])].filter(t => t.length >= 2).slice(0, 10);

  if (allTags.length === 0) return;

  const fl = page.frameLocator('iframe[name="mainFrame"]');
  try {
    // SE 에디터 태그 입력 필드 찾기
    const tagInput = fl.locator('input.se-tag-input__input, input[placeholder*="태그"], input[placeholder*="tag"]').first();
    if (await tagInput.isVisible({ timeout: 3000 }).catch(() => false)) {
      for (const tag of allTags) {
        await tagInput.click();
        await page.keyboard.type(tag, { delay: 10 });
        await page.keyboard.press('Enter');
        await page.waitForTimeout(200);
      }
      console.log(`[태그] SE 에디터 태그 입력 완료 (${allTags.length}개)`);
      return;
    }
  } catch { /* 태그 입력 필드 없으면 아래 fallback */ }

  // Fallback: 본문 하단에 태그 텍스트로 입력
  try {
    await focusTextEnd(page);
    await page.waitForTimeout(300);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    const tagText = allTags.map(t => `#${t}`).join(' ');
    await page.keyboard.type(tagText, { delay: 5 });
    console.log(`[태그] 본문 하단 태그 입력 완료 (${allTags.length}개)`);
  } catch (err) {
    console.warn(`[태그] 입력 실패: ${err instanceof Error ? err.message : err}`);
  }
}

