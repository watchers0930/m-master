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
test('카페 HTML: 표는 선·칸 여백을 갖는다(셀에만 스타일)',()=>{
  const html=buildNaverCafeContent('| 위험 | 조치 |\n|---|---|\n| 근저당 | 상담 |\n다음 문단');
  assert.ok(html.includes('<table border="1" cellpadding="8" cellspacing="0" style="border-collapse:collapse;margin:12px 0">'),html);
  assert.ok(html.includes('<th style="border:1px solid #ccc;padding:8px 12px;background:#f5f5f5">위험</th>'),html);
  assert.ok(html.includes('<td style="border:1px solid #ccc;padding:8px 12px">근저당</td>'),html);
  assert.ok(!/<(p|h2|li|ul)[^>]*style=/.test(html),html);
});
