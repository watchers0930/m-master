// lib/ads/tracking/spec.ts — 네이버 웹 전환 추적(wcs.trans) 규격: 전환 유형·공통키 형식 (4.5단계).
// 근거: 공식 가이드 naver.github.io/conversion-tracking 01_script_guide_wcstrans(Version 20260609_01) 2.4.2 표, 12-06 확인.
//  - type 은 한글 이름이 아니라 코드명을 넣어야 한다. 구매(purchase)는 전환가치(value)가 필수.
//  - 테스트는 코드 앞에 'test_' 를 붙이라고 권장한다(옛 cnv 전환이 같은 유형 trans 한 번으로 영구 필터링되는 것을 막기 위해).
export type ConversionType = { code: string; label: string; reported: boolean };

export const CONVERSION_TYPES: readonly ConversionType[] = [
  { code: "purchase", label: "구매완료", reported: true },
  { code: "sign_up", label: "회원가입 완료", reported: true },
  { code: "lead", label: "신청완료(상담·연락처 남김)", reported: true },
  { code: "schedule", label: "예약 완료", reported: true },
  { code: "add_to_cart", label: "장바구니 담기", reported: true },
  { code: "add_to_wishlist", label: "상품 찜/저장", reported: true },
  { code: "view_content", label: "컨텐츠 보기", reported: true },
  { code: "subscribe", label: "구독", reported: true },
  { code: "begin_checkout", label: "결제 시작", reported: false },
  { code: "save_store", label: "스토어 찜/저장", reported: false },
  { code: "inquiry", label: "문의/상담하기", reported: false },
  { code: "call", label: "전화하기", reported: false },
  { code: "view_product", label: "상품 상세보기", reported: false },
  { code: "search", label: "검색하기", reported: false },
  { code: "share", label: "공유하기", reported: false },
  { code: "clip_coupon", label: "쿠폰 발급받기", reported: false },
  { code: "view_item_list", label: "상품/서비스 목록 보기", reported: false },
  { code: "about_us", label: "업체 소개보기", reported: false },
  { code: "staff", label: "서비스 제공자 보기", reported: false },
  { code: "location", label: "사업장 위치 보기/길찾기", reported: false },
  { code: "promotion", label: "이벤트/프로모션 신청", reported: false },
  { code: "add_contact_method", label: "의사소통채널 추가", reported: false },
  { code: "opt_in_marketing", label: "마케팅 수신동의", reported: false },
  { code: "review", label: "리뷰/평가 쓰기", reported: false },
  ...Array.from({ length: 10 }, (_, i) => ({ code: `custom${String(i + 1).padStart(3, "0")}`, label: `사용자정의 ${i + 1}`, reported: true })),
];
export const CONVERSION_CODES: readonly string[] = CONVERSION_TYPES.map((t) => t.code);
export const MAX_CONVERSION_TYPES = 10;

/** 공통키(네이버 광고 → 도구 → 전환 추적 관리에 보이는 s_… 값). 공식 문서에 형식이 없어 넉넉히 받는다(⚠️ 12-06 실물 s_125a653948c7). */
export const WCS_KEY_RE = /^s_[A-Za-z0-9]{8,40}$/;
/** 페이지 HTML 에서 공통키 후보를 찾는 식(같은 형식, 단어 경계). */
export const WCS_KEY_IN_TEXT = /\bs_[A-Za-z0-9]{8,40}\b/g;
export const WCS_SCRIPT_HOST = "wcs.naver.net/wcslog.js";
