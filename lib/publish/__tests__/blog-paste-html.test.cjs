require('../../visibility/__tests__/register.cjs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {markdownToBlogHtml,inlineFormat,extractBodyTags}=require('../naver-blog-html.ts');
const {tagCandidates,orderKeywords}=require('../blog-html.ts');
const {parseBlogPostUrl}=require('../blog-url.ts');

test('블로그 붙여넣기 HTML: 소제목·목록·표·인용·구분선, 글 제목(#)은 본문에서 뺀다',()=>{
  const html=markdownToBlogHtml([
    '# 글 제목','','## 목차','1. [첫 장](#첫-장)','2. 둘째','','### Q. 질문?','#### 실무 팁:',
    '- **표제부**: 위치','  - 들여쓴 항목','- 다음','','| 항목 | 방법 |','|---|---|','| 근저당 | 등기부 |','',
    '> **주택임대차보호법**','> 둘째 줄','','---','본문 *강조* 문장',
  ].join('\n'));
  assert.ok(!html.includes('글 제목'),html);
  assert.ok(html.includes('<h2>목차</h2>')&&html.includes('<h3>Q. 질문?</h3>')&&html.includes('<h3>실무 팁:</h3>'),html);
  assert.ok(html.includes('<ol>\n<li>첫 장\n</li>\n<li>둘째\n</li>\n</ol>'),'목차 #앵커 링크는 글만 남는다\n'+html);
  assert.ok(html.includes('<ul>\n<li><strong>표제부</strong>: 위치\n<ul>\n<li>들여쓴 항목\n</li>\n</ul>\n</li>\n<li>다음\n</li>\n</ul>'),'하위 목록은 상위 li 안\n'+html);
  assert.ok(html.includes('<th>항목</th>')&&html.includes('<td>근저당</td>')&&!html.includes('---|'),html);
  assert.ok(html.includes('<blockquote><strong>주택임대차보호법</strong><br>둘째 줄</blockquote>'),html);
  assert.ok(html.includes('<hr>')&&html.includes('<p>본문 <em>강조</em> 문장</p>'),html);
  assert.ok(!/(^|[^<])##|\*\*/.test(html.replace(/<[^>]+>/g,'')),'마크다운 기호가 글자로 남지 않는다');
});

test('블로그 붙여넣기 HTML: 사진은 http(s) 주소만 순서대로, 빈 주소·data:·속성 탈출은 넣지 않는다',()=>{
  const html=markdownToBlogHtml('[이미지: 하나]\n[이미지: 둘]\n[이미지: 셋]\n[이미지: 넷]',
    ['https://e.com/a.jpg','','data:image/jpeg;base64,AAAA','https://e.com/b.jpg" onerror="x']);
  assert.equal((html.match(/<img /g)||[]).length,1,html);
  assert.ok(html.includes('src="https://e.com/a.jpg" alt="하나"'),html);
  assert.ok(!html.includes('data:')&&!html.includes('onerror="x'),html);
});

test('블로그 붙여넣기 HTML: 코드 블록 울타리(```)는 버리고 안의 표는 변환, 문단 중간 이미지 표시는 지운다(운영 글 실측)',()=>{
  const html=markdownToBlogHtml('앞 문장 [이미지: 낀 표시] 뒤 문장\n```markdown\n| a | b |\n|---|---|\n| 1 | 2 |\n```',['https://e.com/a.jpg']);
  assert.ok(!html.includes('`')&&html.includes('<td>1</td>'),html);
  assert.ok(html.includes('<p>앞 문장 뒤 문장</p>')&&!html.includes('<img'),html);
});

test('블로그 붙여넣기 HTML: 본문 끝 해시태그 줄(**태그:** #a #b)은 빼고, 해시태그가 든 일반 문장은 남긴다',()=>{
  const html=markdownToBlogHtml('본문\n\n**태그:** #전세사기예방 #VESTRA #2026년\n태그: #a\n#해시태그는 이렇게 씁니다');
  assert.ok(!html.includes('#전세사기예방')&&!html.includes('#a<'),html);
  assert.ok(html.includes('#해시태그는 이렇게 씁니다'),html);
  assert.deepEqual(extractBodyTags('본문\n**태그:** #전세사기예방 #VESTRA\n#해시태그는 이렇게'),['전세사기예방','VESTRA']);
});

test('블로그 붙여넣기 HTML: 원문 HTML·스크립트는 글자로, 링크는 http(s)만 살리고 코드 기호는 벗긴다',()=>{
  const s=inlineFormat('<script>alert(1)</script> [바로가기](https://vestra.ai.kr) [나쁨](javascript:alert(1)) `**2026년**` https://vestra.ai.kr/rights');
  assert.ok(s.includes('&lt;script&gt;')&&!s.includes('<script>'),s);
  assert.ok(s.includes('<a href="https://vestra.ai.kr">바로가기</a>'),s);
  assert.ok(!s.includes('javascript:')&&s.includes('나쁨'),s);
  assert.ok(s.includes('<strong>2026년</strong>')&&!s.includes('`'),s);
  assert.ok(s.includes('<a href="https://vestra.ai.kr/rights">https://vestra.ai.kr/rights</a>'),s);
});

test('반증 검토 회귀: 끊긴 번호 목록은 원래 번호로, 날짜 문장은 목록이 아니다, 주소 뒤 한글·마침표는 링크 밖, 자리 표시 누수 없음',()=>{
  const ol=markdownToBlogHtml('1. **첫째**\n설명\n\n2. **둘째**\n설명\n\n3. 셋째');
  assert.ok(ol.includes('<ol start="2">')&&ol.includes('<ol start="3">'),ol);
  const date=markdownToBlogHtml('2026. 12. 10 기준으로 정리했습니다.');
  assert.equal(date,'<p>2026. 12. 10 기준으로 정리했습니다.</p>');
  assert.ok(inlineFormat('https://example.com/page에서 확인').startsWith('<a href="https://example.com/page">https://example.com/page</a>에서'));
  assert.ok(inlineFormat('주소 https://a.com/x. 끝').includes('<a href="https://a.com/x">https://a.com/x</a>. 끝'));
  const mixed=inlineFormat('출처 https://a.com[자세히](https://b.com/x) 참고');
  assert.ok(mixed.includes('<a href="https://a.com">')&&mixed.includes('<a href="https://b.com/x">자세히</a>')&&!mixed.includes(''),mixed);
});

test('반증 검토 회귀(HIGH): 붙여 쓴 해시태그 줄도 순식간에 판정한다(지수 시간 정규식 제거)',()=>{
  for (const line of ['태그: '+'#부동산'.repeat(22)+' 등','태그: '+'#a'.repeat(400)+' 끝','태그: '+'#a '.repeat(5000)]) {
    const t=Date.now(); extractBodyTags(line); markdownToBlogHtml(line); assert.ok(Date.now()-t<200,`${Date.now()-t}ms`);
  }
});

test('태그 후보: 문장부호로 끝나는 조각·1글자·중복 제거, 공백 제거, 최대 10개',()=>{
  assert.deepEqual(tagCandidates(['집주인','방법:','세','집주인','미납국세 열람','#납세증명서']),['집주인','미납국세열람','납세증명서']);
  assert.equal(tagCandidates(Array.from({length:15},(_,i)=>'키워드'+i)).length,10);
});

test('태그 후보: 제목을 낱말로 쪼갠 키워드는 뒤로(운영 12-11 글 실데이터)',()=>{
  const kw=['집주인','세금','체납','확인','방법:','등기부에','나오는','전세','계약','확인하는','전세권설정등기','임차권등기','임대인세금체납확인','집주인 세금 체납','미납국세 열람','납세증명서','전세계약주의사항'];
  const topic='집주인 세금 체납 확인 방법: 등기부에 안 나오는 체납, 전세 계약 전 확인하는 법';
  assert.deepEqual(tagCandidates(orderKeywords(kw,topic)).slice(0,7),['집주인','전세권설정등기','임차권등기','임대인세금체납확인','집주인세금체납','미납국세열람','납세증명서'],'맨 앞(실측 검색어 자리)은 옮기지 않는다');
  assert.deepEqual(orderKeywords(['전세계약주의사항','전세','계약','주의사항'],'전세계약주의사항'),['전세계약주의사항','전세','계약','주의사항'],'제목이 낱말 하나면 그대로');
  assert.deepEqual(orderKeywords(['근저당확인','근저당','확인','등기부'],'근저당 확인 방법'),['근저당확인','등기부','근저당','확인']);
});

test('블로그 글 주소: 일반·모바일·PostView 형식을 표준형으로, 그 밖은 거부',()=>{
  const want={blogId:'bmicns',logNo:'224506950695',url:'https://blog.naver.com/bmicns/224506950695'};
  for (const u of ['https://blog.naver.com/bmicns/224506950695','https://m.blog.naver.com/BMICNS/224506950695?referrerCode=0',
    'https://blog.naver.com/PostView.naver?blogId=bmicns&logNo=224506950695','  https://m.blog.naver.com/PostView.naver?blogId=bmicns&logNo=224506950695 '])
    assert.deepEqual(parseBlogPostUrl(u),want,u);
  for (const u of ['https://blog.naver.com/bmicns','https://evil.com/bmicns/224506950695','https://blog.naver.com.evil.com/bmicns/224506950695',
    'javascript:alert(1)','https://blog.naver.com/bmicns/12','https://blog.naver.com/MyBlog.naver/224506950695','not a url'])
    assert.equal(parseBlogPostUrl(u),null,u);
});

test('블로그 자동 게시 워크플로는 없다(네이버 약관 — 자동화 수단 로그인·게시 금지, 12-10)',()=>{
  const dir=path.resolve(__dirname,'../../../.github/workflows');
  for (const f of fs.readdirSync(dir)) {
    const yml=fs.readFileSync(path.join(dir,f),'utf8');
    assert.ok(!/naver-blog|publish-naver-blog/.test(yml),f+' 가 네이버 블로그 게시 스크립트를 실행한다');
  }
});

// 12-16: 블로그 → 사이트 방문이 GA4에서 구분되지 않던 측정 공백. 게시용 HTML의 자사 링크 주소에만 UTM(보이는 글자·외부 링크·기존 UTM은 그대로).
test('블로그 게시용 HTML: 자사 링크에만 UTM, 보이는 글자는 원래 주소, 인용문 링크 포함, 기존 utm 보존', () => {
  const { siteLinkTagger } = require('../../marketing/utm.ts');
  const tag = siteLinkTagger('https://vestra.ai.kr', { source: 'naver_blog', medium: 'content', campaign: 'minteq', content: 'c1' });
  const md = [
    '본문 https://vestra.ai.kr 에서 시작하세요.',
    '[권리분석](https://www.vestra.ai.kr/rights) · [법령](https://www.law.go.kr/x)',
    '> 인용 https://vestra.ai.kr/jeonse',
    '이미 표시 https://vestra.ai.kr/?utm_source=x',
  ].join('\n\n');
  const html = markdownToBlogHtml(md, [], tag);
  const U = 'utm_source=naver_blog&amp;utm_medium=content&amp;utm_campaign=minteq&amp;utm_content=c1';
  assert.ok(html.includes(`<a href="https://vestra.ai.kr/?${U}">https://vestra.ai.kr</a>`), html);
  assert.ok(html.includes(`<a href="https://www.vestra.ai.kr/rights?${U}">권리분석</a>`), 'www도 자사 도메인');
  assert.ok(html.includes('<a href="https://www.law.go.kr/x">법령</a>'), '외부 링크는 그대로');
  assert.ok(html.includes(`<blockquote>인용 <a href="https://vestra.ai.kr/jeonse?${U}">`), '인용문 링크도 변환');
  assert.ok(html.includes('<a href="https://vestra.ai.kr/?utm_source=x">'), '이미 있는 utm은 덮지 않는다');
  assert.equal(markdownToBlogHtml(md, []).includes('utm_source=naver_blog'), false, '변환기를 안 주면 그대로(기존 호출부 동작)');
});
