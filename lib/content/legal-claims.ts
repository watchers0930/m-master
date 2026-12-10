// lib/content/legal-claims.ts — 법률·제도 설명 문장 찾기(사람 확인용 표시). 맞고 틀림을 판정하지 않는다.
// 12-10 운영: 12-11 글 초안에 법률 오류 4건(미납국세 열람 '임대인 동의 하에'만, 전세권=확정일자 혼동, 임차권등기 시점 등)이
// 있었는데 AI 검수는 법률 92점을 줬다(같은 종류 AI의 자기 채점). 그래서 AI 판정 대신, 법 이름·조문 번호·전세 제도 용어가 든
// 문장을 짚어 승인 전에 사람이 법령 원문과 대조하게 한다. 근거 자료(RAG)에 법률 문서가 없어 생성 AI가 기억으로 쓰는 영역이다.

// 법 이름은 목록으로만 — '[가-힣]+법' 같은 넓은 규칙은 '방법·해법·문법'을 잡는다.
const LAW_NAMES = [
  '민법', '주택임대차보호법', '주임법', '상가건물 임대차보호법', '상가임대차법', '부동산등기법', '민사집행법', '국세징수법', '국세기본법',
  '지방세징수법', '지방세기본법', '지방세법', '소득세법', '종합부동산세법', '공인중개사법', '부동산 거래신고 등에 관한 법률', '전세사기특별법',
  '전세사기피해자 지원 및 주거안정에 관한 특별법', '주택도시기금법', '민간임대주택에 관한 특별법', '임대차3법',
];
// 전세·임대차 제도 용어(조건·효력·절차를 설명하면 법률 주장이 된다)
const LEGAL_TERMS = [
  '확정일자', '대항력', '우선변제', '최우선변제', '소액임차인', '전세권', '임차권등기', '미납국세', '미납 국세', '미납지방세', '미납 지방세',
  '납세증명서', '계약갱신요구권', '계약갱신청구권', '갱신요구권', '묵시적 갱신', '당해세', '법정기일', '배당요구', '전입신고',
  '전세보증금반환보증', '반환보증', '임대차 신고', '임대차신고',
];
// 근저당·경매·압류·특약처럼 이 분야 글의 거의 모든 문단에 나오는 말은 넣지 않는다 — 경고가 넘쳐 중요한 문장이 묻힌다(운영 글 실측).
const ARTICLE = /제\s*\d+\s*조(?:\s*의\s*\d+)?/u; // 제6조의3 같은 조문 번호
const MAX_CLAIMS = 40;

const squash = (s: string) => s.replace(/\s+/gu, '');
const LAWS = LAW_NAMES.map(squash);
const TERMS = LEGAL_TERMS.map(squash);

/** 문장마다 처음 걸린 법률 표식 하나만(같은 문장 중복 표시 없음). 제목·소제목 줄도 본문과 같이 본다. 최대 40건. */
export function findLegalClaims(text: string): { text: string; sentence: string }[] {
  const out: { text: string; sentence: string }[] = [];
  const seen = new Set<string>();
  for (const sentence of text.replace(/\r/g, '').split(/\n+|(?<=[!?。])\s*|(?<=다\.)\s+|(?<=[.)])\s+(?=\S)/u)) {
    // 굵게 표시(**)를 먼저 지우고, 앞머리의 마크다운 기호와 목록 번호(1. 2) 등 — 뒤가 숫자·점이 아님)만 지운다.
    // 숫자를 통째로 지우면 '2023년 4월…'이 '년 4월…'이 된다(12-10 운영 대조 거짓 지적). '1.5배'·'12.31.'은 번호가 아니다.
    const s = sentence.replace(/\*\*/g, '').replace(/^(?:[#>*\-\s]|\d{1,2}[.)](?![\d.]))+/u, '').trim();
    if (s.length < 6 || seen.has(s)) continue;
    const flat = squash(s);
    const article = s.match(ARTICLE)?.[0];
    const hit = article ?? LAW_NAMES[LAWS.findIndex(l => flat.includes(l))] ?? LEGAL_TERMS[TERMS.findIndex(t => flat.includes(t))];
    if (!hit) continue;
    seen.add(s);
    out.push({ text: hit, sentence: s.slice(0, 300) });
    if (out.length === MAX_CLAIMS) break;
  }
  return out;
}
