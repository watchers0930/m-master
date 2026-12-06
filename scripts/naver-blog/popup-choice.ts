// scripts/naver-blog/popup-choice.ts — 에디터 알림 팝업에서 누를 버튼 고르기 (Playwright와 분리, 단위 테스트 대상)
//
// "작성 중인 글이 있습니다. 이어서 작성하시겠습니까? [취소] [확인]" 에서 '확인'을 누르면 예전 내용 뒤에 새 본문이 이어 붙는다.
// 예전 코드는 취소·닫기·확인 중 화면 순서상 먼저 나오는 버튼을 눌러, 버튼 순서가 바뀌면 이어쓰기가 됐다(12-06 dry-run 관찰).
// 문구 우선순위로 고른다: 새 글로 시작하는 버튼 → 닫기 → (이어쓰기 질문이 아닐 때만) 확인 → 첫 버튼.
const SAFE_FIRST = ['새글', '취소', '닫기'];
const RESUME_PROMPT = /이어서|작성\s*중인|작성중인|불러오/;

/** 누를 버튼의 위치. 안전한 버튼이 없으면 -1(호출부가 Escape 로 닫는다). */
export function pickDismissIndex(popupText: string, labels: string[]): number {
  const norm = labels.map((l) => l.replace(/\s+/g, ''));
  for (const word of SAFE_FIRST) {
    const i = norm.findIndex((l) => l.includes(word));
    if (i >= 0) return i;
  }
  // 이어쓰기 질문에서는 '확인'·첫 버튼이 곧 이어쓰기일 수 있다 — 누르지 않는다.
  if (RESUME_PROMPT.test(popupText)) return -1;
  const ok = norm.findIndex((l) => l.includes('확인'));
  if (ok >= 0) return ok;
  return labels.length > 0 ? 0 : -1;
}
