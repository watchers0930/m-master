// scripts/naver-blog/popup-choice.ts — 에디터 알림 팝업에서 누를 수 있는 버튼 문구 (Playwright와 분리, 단위 테스트 대상)
//
// "작성 중인 글이 있습니다. 이어서 작성하시겠습니까? [취소] [확인]" 에서 '확인'을 누르면 예전 내용 뒤에 새 본문이 이어 붙는다.
// 예전 코드는 취소·닫기·확인 중 화면 순서상 먼저 나오는 버튼을 눌러, 버튼 순서가 바뀌면 이어쓰기가 됐다(12-06 dry-run 관찰).
// 문구로 이어쓰기 질문을 가려내는 방식은 문구가 바뀌면 뚫리고, 위치 번호로 누르면 그사이 순서가 바뀔 수 있다(codex 12-06 HIGH).
// → '확인'은 어떤 팝업에서도 누르지 않는다. 아래 문구를 우선순위대로 찾아 Playwright 로케이터로 바로 누르고(클릭 시점에 문구 재확인),
//   없으면 Esc → 레이어 제거(editor.ts)로 닫는다.
export const SAFE_BUTTON_WORDS = ['새글', '취소', '닫기'] as const;

/** 버튼 문구 패턴 — 글자 사이 공백 허용('새 글 쓰기', '취 소'). '확인'·'이어쓰기'는 어떤 패턴에도 걸리지 않는다. */
export function buttonTextPattern(word: (typeof SAFE_BUTTON_WORDS)[number]): RegExp {
  return new RegExp([...word].join('\\s*'));
}
