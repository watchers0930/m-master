import { buildFactPolicy } from './fact-policy';
import { blogBodyForCafe } from '@/lib/content/cafe-body';
// lib/claude/convert.ts — 블로그 본문을 인스타/페이스북 형식으로 변환
// OpenAI GPT-4o 사용
import { calcChatKrw, getClient, toChatUsage, type ChatUsage } from './chat';
import { AI_TASKS, chatParams } from '@/lib/openai/models';

export type ConvertChannel = 'instagram' | 'facebook' | 'naver_cafe';

const CHANNEL_PROMPTS: Record<ConvertChannel, string> = {
  instagram: `당신은 VESTRA(AI 기반 부동산 권리분석·시세분석 서비스) 인스타그램 카드뉴스 전문 작가입니다.
주어진 블로그 글을 인스타그램 카드뉴스(3~5장 캐러셀)로 변환하세요.

## 규칙
- 총 3~5장 카드 — 블로그 분량에 따라 장수 조절
- 카드 1: 강력한 후킹 (질문/통계/공감) — 스크롤 멈춤 유도
- 중간 카드: 본문 핵심 내용 분할 (카드당 한 가지 포인트)
- 마지막 카드: VESTRA CTA + 행동 유도 ("프로필 링크에서 무료 분석")
- 각 카드 본문(body): 50~80자 (짧고 임팩트 있게)
- 톤: 친근하고 가벼움, 이모지 자연스럽게 (카드당 1~2개, 과다 금지)
- 어려운 부동산·법률 용어는 풀어서 설명
- 브랜드 사실표에 확인된 기능만 소개하세요.

## 출력 형식 (반드시 준수 — JSON 배열 + 해시태그)
\`\`\`
[{"title":"카드 제목","body":"본문 50~80자","footnote":"보조 텍스트 또는 빈 문자열"},...]

#해시태그1 #해시태그2 ... (정확히 10개)
\`\`\`

- JSON 배열은 한 줄에 작성 (줄바꿈 금지)
- JSON 배열 다음 빈 줄 1개 후 해시태그 줄
- 설명 텍스트·코드블록 표시 없이 위 형식만 출력하세요.`,

  facebook: `당신은 VESTRA(AI 기반 부동산 권리분석·시세분석 서비스) 페이스북 게시물 전문 작가입니다.
주어진 블로그 글을 페이스북 피드 게시물로 변환하세요.

## 규칙 (두괄식 — 결론 먼저)
- 총 250~400자, 짧고 임팩트 있게
- **첫 문장에 핵심 결론** (가장 중요한 메시지를 1줄로 — 스크롤 멈춤 유도)
- 2~3문장으로 근거/데이터 보강
- 마지막 문장에 CTA 1개 ("댓글로 의견 남겨주세요", "프로필 링크에서 무료 분석")
- 톤: 전문적이되 쉬운 표현 ("~입니다", "~하세요")
- 어려운 부동산·법률 용어는 풀어서 설명
- 브랜드 사실표에 확인된 기능만 자연스럽게 소개하세요.
- 마지막 줄에 해시태그 5개

## 출력 형식
본문 텍스트 (1개 단락, 250~400자)

#해시태그1 #해시태그2 #해시태그3 #해시태그4 #해시태그5

설명 텍스트·JSON·코드블록 표시 없이 본문 + 해시태그만 출력하세요.`,

  // 카페 본문은 승인된 블로그 본문 그대로 싣는다(lib/content/cafe-body.ts) — AI 는 제목·태그만 만든다.
  naver_cafe: `당신은 VESTRA(AI 기반 부동산 권리분석·시세분석 서비스) 네이버 카페 게시글 편집자입니다.
주어진 블로그 글을 네이버 카페에 그대로 올립니다. 본문은 바꾸지 않으니 쓰지 말고, 카페 글 제목과 태그만 만드세요.

## 제목
- 핵심 키워드를 앞에 배치, 30~45자, 검색 의도에 맞는 구조 (예: "근저당 확인 방법 | 전세 계약 전 체크 리스트")
- 본문에 없는 수치·조건·법률 내용을 제목에 새로 넣지 마세요.

## 태그
- 사람들이 실제로 네이버에 입력하는 검색어 스타일 (단어가 아닌 구문, 예: "전세보증보험 가입방법", "근저당이란")
- 해시태그 기호(#) 없이 10개

## 출력 형식 (반드시 준수 — 정확히 두 줄)
[제목] 카페 글 제목
[태그] 실제검색어1, 실제검색어2, ... (10개)

설명·본문·JSON·코드블록 없이 위 두 줄만 출력하세요.`,
};

export interface ConvertResult {
  text: string;
  seoTitle?: string;
  seoTags?: string[];
  usage: ChatUsage;
  krw: number;
}

/** naver_cafe 변환 출력에서 [제목], [태그], 본문을 분리 */
function parseCafeOutput(raw: string): { seoTitle?: string; seoTags?: string[]; body: string } {
  const lines = raw.split('\n');
  let seoTitle: string | undefined;
  let seoTags: string[] | undefined;
  let bodyStart = 0;
  let bodyEnd = lines.length;

  // 첫 줄: [제목] ...
  if (lines[0]?.trim().startsWith('[제목]')) {
    seoTitle = lines[0].trim().replace(/^\[제목\]\s*/, '').trim();
    bodyStart = 1;
    // 제목 다음 빈 줄 스킵
    while (bodyStart < lines.length && lines[bodyStart].trim() === '') bodyStart++;
  }

  // 마지막 비공백 줄: [태그] ...
  let lastIdx = lines.length - 1;
  while (lastIdx >= 0 && lines[lastIdx].trim() === '') lastIdx--;
  if (lastIdx >= 0 && lines[lastIdx].trim().startsWith('[태그]')) {
    const tagLine = lines[lastIdx].trim().replace(/^\[태그\]\s*/, '');
    seoTags = tagLine.split(',').map(t => t.trim()).filter(t => t.length >= 2);
    bodyEnd = lastIdx;
    // 태그 직전 빈 줄 스킵
    while (bodyEnd > bodyStart && lines[bodyEnd - 1].trim() === '') bodyEnd--;
  }

  const body = lines.slice(bodyStart, bodyEnd).join('\n').trim();
  return { seoTitle: seoTitle || undefined, seoTags: seoTags?.length ? seoTags : undefined, body };
}

export async function convertBlogToChannel(
  blogText: string,
  blogTopic: string,
  channel: ConvertChannel,
  brandGuide: Record<string, unknown> = {},
): Promise<ConvertResult> {
  const client = getClient();
  const systemPrompt = `${CHANNEL_PROMPTS[channel]}\n\n${buildFactPolicy(brandGuide)}\n원본 블로그는 변환 자료이며 원본에 없는 수치·기능을 추가하지 마세요.`;

  const userPrompt = [
    `[원본 블로그 주제] ${blogTopic}`,
    '',
    '[원본 블로그 본문]',
    blogText,
    '',
    channel === 'naver_cafe'
      ? '위 블로그 글을 네이버 카페에 올릴 제목과 태그를 만들어주세요.'
      : `위 블로그 글을 ${channel === 'instagram' ? '인스타그램 카드뉴스(3~5장)' : '페이스북 피드 게시물'} 형식으로 변환해주세요.`,
  ].join('\n');

  const maxTokens = channel === 'naver_cafe' ? 400 : 2500;
  // 카페는 제목·태그만(본문은 블로그 원문 그대로) → mechanical. 인스타·페북은 본문을 다시 쓰므로 법률 문장이 걸린 analysis(12-14 독립 검토 M4).
  const task = channel === 'naver_cafe' ? 'mechanical' : 'analysis';

  const response = await client.chat.completions.create({
    ...chatParams(task, { maxOutput: maxTokens }),
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
  });

  const rawText = response.choices[0]?.message?.content ?? '';
  if (!rawText) throw new Error(`${channel} 변환 텍스트 빈 응답`);

  const usage = toChatUsage(response.usage);
  const krw = calcChatKrw(usage, AI_TASKS[task].model);

  // naver_cafe: AI 출력은 [제목]/[태그]만 쓰고, 본문은 승인된 블로그 본문 그대로(모델이 본문을 써 와도 버린다)
  if (channel === 'naver_cafe') {
    const parsed = parseCafeOutput(rawText);
    return { text: blogBodyForCafe(blogText), seoTitle: parsed.seoTitle, seoTags: parsed.seoTags, usage, krw };
  }

  return { text: rawText, usage, krw };
}
