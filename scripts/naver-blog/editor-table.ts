// scripts/naver-blog/editor-table.ts — 마크다운 표를 네이버 SE 에디터의 '진짜 표 모듈'로 넣는다.
// 경위(12-07): 예전에는 칸을 '│'로 이은 글자 줄로 타이핑해 게시 글에서 표가 어긋나 보였다(대장 지적).
// 12-07 실제 에디터 실측으로 확인한 조작만 쓴다:
//  - 툴바 '표'(data-name="table") → 기본 3×3 표. 커서가 있던 빈 문단이 표로 바뀐다 → 미리 빈 문단을 하나 더 만들어 표 아래 문단을 남긴다.
//  - 칸 이동은 Tab 이 안 된다(전부 첫 칸에 들어감) → 칸마다 클릭해 입력.
//  - 행·열 추가는 표 안 '.se-cell-add-button'("N열 다음에 열 추가"), 줄이기는 '.se-cell-select-button'("N열 선택") → '삭제'.
//  - 스타일 'table_layout1' = 머리글 회색 배경 + 전체 테두리.
// HTML 붙여넣기는 에디터가 무시해 탈락. 실패 시 글자 방식으로 대신하지 않는다 — 깨진 표가 조용히 게시되지 않게 오류로 멈춘다(dry-run 이 잡는다).
import type { Page, FrameLocator, Locator } from 'playwright';
import { MOD_KEY, tableCells, insertLeadingMarker } from './editor-format';

const TABLE_STYLE = 'table_layout1';
const MAX_ROWS = 30;
const MAX_COLS = 8;

/** 표 줄(머리글·구분선·데이터)을 칸 행렬로 — 칸 수는 머리글 기준, 모자란 칸은 빈 칸, 남는 칸은 버린다. 마크다운 강조(**)는 뗀다. */
export function tableMatrix(tableLines: string[]): string[][] {
  const clean = (c: string) => c.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`/g, '').trim();
  const header = tableCells(tableLines[0]).map(clean);
  const cols = Math.min(header.length, MAX_COLS);
  const rows = [header, ...tableLines.slice(2).map((l) => tableCells(l).map(clean))].slice(0, MAX_ROWS + 1);
  return rows.map((r) => Array.from({ length: cols }, (_, k) => r[k] ?? ''));
}

const cell = (tbl: Locator, r: number, k: number) => tbl.locator('tr').nth(r).locator('td').nth(k);

async function shape(tbl: Locator): Promise<{ rows: number; cols: number }> {
  const rows = await tbl.locator('tr').count();
  const cols = rows ? await tbl.locator('tr').first().locator('td').count() : 0;
  return { rows, cols };
}

/** 표 크기를 목표에 맞춘다 — 늘리기는 마지막 줄 다음에 추가, 줄이기는 마지막 줄 선택 후 삭제. */
async function resize(page: Page, fl: FrameLocator, tbl: Locator, want: { rows: number; cols: number }): Promise<void> {
  for (const axis of ['열', '행'] as const) {
    const key = axis === '열' ? 'cols' : 'rows';
    for (let guard = 0; guard < MAX_ROWS + MAX_COLS; guard++) {
      const now = (await shape(tbl))[key];
      if (now === want[key]) break;
      await cell(tbl, 0, 0).locator('.se-text-paragraph').first().click();
      // 표 가장자리의 작은 조작 버튼은 화면 밖으로 판정돼 클릭이 막힐 때가 있어 클릭 이벤트를 직접 보낸다(12-07 실측)
      if (now < want[key]) {
        await tbl.locator('.se-cell-add-button', { hasText: `${now - 1}${axis} 다음에 ${axis} 추가` }).first().dispatchEvent('click');
      } else {
        await tbl.locator('.se-cell-select-button', { hasText: `${now - 1}${axis} 선택` }).first().dispatchEvent('click');
        await page.waitForTimeout(200);
        await fl.locator('.se-cell-context-menu-button', { hasText: '삭제' }).first().dispatchEvent('click');
      }
      await page.waitForTimeout(250);
    }
    const got = (await shape(tbl))[key];
    if (got !== want[key]) throw new Error(`[표] ${axis} 수를 맞추지 못함(목표 ${want[key]}, 실제 ${got})`);
  }
}

const ANCHOR = 'data-mm-table-anchor';
async function placeCursorOnPreviousParagraph(page: Page, fl: FrameLocator): Promise<void> {
  const frame = page.frame('mainFrame');
  if (!frame) throw new Error('[표] 에디터 프레임 없음');
  const ok = await frame.evaluate((attr) => {
    document.querySelectorAll(`[${attr}]`).forEach((el) => el.removeAttribute(attr));
    const n = getSelection()?.anchorNode;
    const comp = n && (n.nodeType === 1 ? (n as Element) : n.parentElement)?.closest('.se-component');
    const paras = comp ? Array.from(comp.querySelectorAll('.se-text-paragraph')) : [];
    const target = paras[paras.length - 2];
    if (!target || (target.textContent ?? '').replace(/\u200b/g, '').trim()) return false; // 비어 있어야 표 자리
    target.setAttribute(attr, '1');
    return true;
  }, ANCHOR);
  if (!ok) throw new Error('[표] 표를 넣을 빈 문단을 찾지 못함');
  await fl.locator(`[${ANCHOR}]`).click();
  await page.waitForTimeout(300); // 에디터가 커서를 옮긴 뒤 다음 조작(클릭 직후 입력이 다른 문단에 들어간 적 있음, 12-07)
}

export async function typeTableBlock(page: Page, tableLines: string[]): Promise<void> {
  const fl = page.frameLocator('iframe[name="mainFrame"]');
  const matrix = tableMatrix(tableLines);
  const want = { rows: matrix.length, cols: matrix[0].length };

  // 지금 커서는 빈 문단 — 아래에 빈 문단을 하나 더 두고 위 문단을 표로 바꾼다(표 다음 글을 이어 쓸 자리).
  // 위 문단으로는 화살표 대신 직접 클릭한다 — ArrowUp 이 문단 묶음의 첫 문단으로 가서 표가 글 앞에 끼어든 적이 있다(12-07 실측).
  await page.keyboard.press('Enter');
  await placeCursorOnPreviousParagraph(page, fl);
  const tables = fl.locator('.se-component.se-table');
  const before = await tables.count();
  await fl.locator('button[data-name="table"]').first().click();
  await tables.nth(before).waitFor({ state: 'visible', timeout: 10000 });
  const tbl = tables.nth(before);
  await tbl.scrollIntoViewIfNeeded();

  await resize(page, fl, tbl, want);

  for (let r = 0; r < want.rows; r++) {
    for (let k = 0; k < want.cols; k++) {
      const text = matrix[r][k];
      if (!text) continue;
      await cell(tbl, r, k).locator('.se-text-paragraph').first().click();
      await page.waitForTimeout(80);
      if (r === 0) await page.keyboard.press(`${MOD_KEY}+b`);
      await page.keyboard.type(await insertLeadingMarker(page, text), { delay: 5 }); // '1. ' 자동 목록 방지
      if (r === 0) await page.keyboard.press(`${MOD_KEY}+b`);
    }
  }

  await cell(tbl, 0, 0).locator('.se-text-paragraph').first().click();
  await fl.locator('button[data-name="table-style"]').click();
  await fl.locator(`button[data-value="${TABLE_STYLE}"]`).click();
  await page.waitForTimeout(300);

  // 입력 결과를 다시 읽어 원본과 대조 — 다르면 게시하지 않는다
  const got = await tbl.evaluate((el) => Array.from(el.querySelectorAll('tr')).map((tr) =>
    Array.from(tr.querySelectorAll('td')).map((td) => (td.querySelector('.se-text-paragraph')?.textContent ?? '').replace(/\u200b/g, '').trim())));
  if (JSON.stringify(got) !== JSON.stringify(matrix)) throw new Error('[표] 입력 결과가 원본과 다름 — 게시 중단');

  // 표 바로 다음 문단으로 커서를 옮긴다(화살표로는 표 전체가 선택될 뿐 밖으로 나가지 않음)
  await tbl.locator('xpath=following-sibling::*[contains(@class,"se-component")][1]').locator('.se-text-paragraph').first().click();
  await page.waitForTimeout(300);
  await page.keyboard.press('End');
  await page.waitForTimeout(150);
  console.log(`[표] 표 모듈 삽입 (${want.rows}행 × ${want.cols}열)`);
}
