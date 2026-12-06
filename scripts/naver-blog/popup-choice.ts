// scripts/naver-blog/popup-choice.ts — 에디터 알림 팝업 버튼·빈 에디터 판정 (Playwright와 분리, 단위 테스트 대상)
//
// "작성 중인 글이 있습니다. 이어서 작성하시겠습니까? [취소] [확인]" 에서 '확인'을 누르면 예전 내용 뒤에 새 본문이 이어 붙는다.
// 버튼을 어떻게 고르든 '닫았다'가 '빈 새 글'을 보장하지 않는다(codex 12-06 HIGH 2회 → 재설계).
//  1) 버튼: 취소 클래스(se-popup-button-cancel, 12-06 실측) → 글자 전체가 정확히 취소·닫기·새 글인 button → Esc → 레이어 제거
//  2) 사후 조건: 입력 직전에 제목·본문이 비어 있는지 확인하고, 아니면 게시하지 않는다(editor.ts assertEditorEmpty).
export const CANCEL_BUTTON = 'button.se-popup-button-cancel';
export const SAFE_BUTTON_WORDS = ['취소', '닫기', '새글'] as const;

/** 버튼 글자 전체가 정확히 일치해야 한다('취소하지 않고 이어쓰기' 같은 문구는 걸리지 않음). 글자 사이 공백 허용. */
export function buttonTextPattern(word: (typeof SAFE_BUTTON_WORDS)[number]): RegExp {
  const core = [...word].join('\\s*');
  return new RegExp(word === '새글' ? `^\\s*${core}\\s*(쓰\\s*기|작\\s*성)?\\s*$` : `^\\s*${core}\\s*$`);
}

/**
 * 빈 새 글 판정 — 허용 목록(12-06 실측: 새 글 = 구성요소 [제목, 글] · 제목 '' · 본문 '').
 * 사진·링크 카드·표 같은 다른 구성요소가 하나라도 있으면 비어 있지 않다(글자만 보면 사진만 남은 이어쓰기를 통과시킨다 — codex 3차 HIGH).
 * 자리표시자·폭 없는 공백은 빼고 본다. 마크업이 바뀌어 판정이 '비어 있지 않음'으로 기울면 게시하지 않는 쪽(안전)으로 멈춘다.
 */
export interface EditorSnapshot { title: string | null; paragraphs: (string | null)[]; kinds: string[] }
export function isEmptyEditor(s: EditorSnapshot): boolean {
  const allowed = s.kinds.length >= 1 && s.kinds.length <= 2 && s.kinds[0] === 'documentTitle' && s.kinds.slice(1).every((k) => k === 'text');
  // 문단을 이어 붙이지 않고 하나씩 본다 — 사용자가 쓴 '|' 를 구분자로 오인해 빈 글로 보던 누락(codex 4차 LOW).
  // 문단을 하나도 못 읽었으면(DOM 변경·렌더링 중) 확인 불가 = 비어 있다고 보지 않는다(codex 5차 LOW).
  return allowed && s.title === '' && s.paragraphs.length > 0 && s.paragraphs.every((p) => p === '');
}

/** 에디터 프레임에서 그대로 평가하는 스크립트(문자열 — 번들러가 함수에 이름 도우미를 끼워 넣지 않게). */
export const EDITOR_SNAPSHOT_SCRIPT = `(() => {
  const strip = (el) => { if (!el) return null; const c = el.cloneNode(true); c.querySelectorAll('.se-placeholder, [class*="placeholder"]').forEach((x) => x.remove()); return (c.textContent || '').replace(/[\\u200B\\uFEFF\\s]/g, ''); };
  return {
    title: strip(document.querySelector('.se-section-documentTitle')),
    paragraphs: Array.from(document.querySelectorAll('.se-component:not(.se-documentTitle) .se-text-paragraph')).map(strip),
    kinds: Array.from(document.querySelectorAll('.se-component')).map((e) => (Array.from(e.classList).find((c) => c.startsWith('se-') && c !== 'se-component' && !/^se-(l-|is-|section)/.test(c)) || '?').replace(/^se-/, '')),
  };
})()`;
