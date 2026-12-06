// lib/ads/tracking/snippet.ts — 고객사 개발자에게 전달할 설치 코드(공통 스크립트 + 유형별 전환 코드) 생성 (4.5단계).
// 형식은 공식 가이드 05_cnv_to_trans_guide 의 T1(공통)·T2(전환) 블록을 그대로 따른다. 순서: T1 → T2(반대면 전환이 안 잡힌다).
// MINTEQ 는 고객사 사이트에 직접 심지 않는다(고객사 코드·배포는 고객사 소유) — 코드만 만들어 보여 준다.
import { CONVERSION_TYPES, WCS_KEY_RE } from "./spec";

export type InstallSnippets = { common: string; conversions: { code: string; label: string; snippet: string }[]; testMode: boolean };

const js = (v: string) => JSON.stringify(v); // 문자열 리터럴 안전하게(따옴표·역슬래시)

/** rootDomain 은 유입 쿠키 도메인(예: example.co.kr). test=true 면 type 앞에 test_ 를 붙인다(공식 권장). */
export function buildInstallSnippets(input: { wcsKey: string; rootDomain: string; types: readonly string[]; test: boolean }): InstallSnippets {
  if (!WCS_KEY_RE.test(input.wcsKey)) throw new Error("invalid_wcs_key");
  if (!/^[a-z0-9.-]{1,253}$/i.test(input.rootDomain)) throw new Error("invalid_root_domain");
  const common = [
    '<script type="text/javascript" src="//wcs.naver.net/wcslog.js"></script>',
    '<script type="text/javascript">',
    "if (window.wcs) {",
    "  if (!wcs_add) var wcs_add = {};",
    `  wcs_add["wa"] = ${js(input.wcsKey)};`,
    `  wcs.inflow(${js(input.rootDomain)});`,
    "  wcs_do();",
    "}",
    "</script>",
  ].join("\n");
  const conversions = input.types.flatMap((code) => {
    const type = CONVERSION_TYPES.find((t) => t.code === code);
    if (!type) return [];
    const lines = [
      "<script type=\"text/javascript\">",
      "if (window.wcs) {",
      "  if (!wcs_add) var wcs_add = {};",
      `  wcs_add["wa"] = ${js(input.wcsKey)};`,
      "  var _conv = {};",
      `  _conv.type = ${js(input.test ? `test_${code}` : code)};`,
      ...(code === "purchase" ? ['  _conv.value = "결제금액(숫자)"; // 구매는 금액이 필수'] : []),
      "  wcs.trans(_conv);",
      "}",
      "</script>",
    ];
    return [{ code, label: type.label, snippet: lines.join("\n") }];
  });
  return { common, conversions, testMode: input.test };
}
