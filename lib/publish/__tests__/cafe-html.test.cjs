require('../../visibility/__tests__/register.cjs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {buildNaverCafeContent}=require('../naver-cafe.ts');
test('카페 HTML: 인용문·이미지 속성 주입 차단',()=>{
  const html=buildNaverCafeContent('> <script>alert(1)</script>\n[이미지: a]\n[이미지: b]\n일반 <b>x</b>',['https://e.com/a.png" onerror="x','javascript:alert(1)']);
  assert.ok(!html.includes('<script>'),html);
  assert.ok(html.includes('&lt;script&gt;'),html);
  assert.ok(!html.includes('onerror="x'),html);
  assert.ok(!html.includes('javascript:'),html);
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;'),html);
});
test('카페 HTML: 표는 border 속성으로 선을 갖고 인라인 스타일은 없다(카페 403·999)',()=>{
  const html=buildNaverCafeContent('| 위험 | 조치 |\n|---|---|\n| 근저당 | 상담 |\n다음 문단');
  assert.ok(html.includes('<table border="1" cellpadding="8" cellspacing="0">'),html);
  assert.ok(html.includes('<th>위험</th>')&&html.includes('<td>근저당</td>'),html);
  assert.ok(!html.includes('style='),html);
});
