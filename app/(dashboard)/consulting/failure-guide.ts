// app/(dashboard)/consulting/failure-guide.ts
// 완료되지 않은 시도의 원인·다음 행동 문구 단일 출처(설계 규칙 §5.2). 최신 시도 띠와 리포트 상세가 공유한다.
// 확인되지 않은 원인(데이터 부족·검증 실패 등)을 단정하지 않는다.
import type { ConsultingStatus } from './types';

const GUIDES: Record<string, string> = {
  llm_failed:
    'AI 결과를 완료된 전략으로 확정하지 못했습니다. 비용과 시도 내용을 확인하세요. 같은 입력은 다시 호출하지 않으므로, 필요하면 데이터나 입력을 보완한 뒤 생성하세요.',
  generation_uncertain:
    '실행 여부와 비용이 확정되지 않았습니다. 새로 생성하지 말고 ‘지금 확인’으로 상태를 조회하세요. 조회는 무료입니다.',
  request_rejected:
    '실행 전에 요청이 거절되어 예약이 해제되었습니다. API 설정을 확인한 뒤 다시 시도할 수 있습니다.',
  expired_unstarted: '시작 전에 만료되어 예약이 해제되었습니다. 다시 시도할 수 있습니다.',
};
const FALLBACK = '완료되지 않았습니다. 상세와 비용을 확인하세요.';

/** 완료면 null. uncertain 은 코드가 비어 있어도 '다시 생성하지 말 것'을 안내해야 하므로 상태를 먼저 본다 */
export function failureGuide(status: ConsultingStatus, failCode: string | null): string | null {
  if (status === 'completed') return null;
  if (status === 'generating') return '전략을 생성하고 있습니다. 상세에서 진행 상태를 확인하세요.';
  if (status === 'uncertain') return GUIDES.generation_uncertain;
  return failCode && Object.hasOwn(GUIDES, failCode) ? GUIDES[failCode] : FALLBACK;
}
