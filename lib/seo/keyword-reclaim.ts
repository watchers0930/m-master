import type { Prisma } from "@prisma/client";

/**
 * 6-8 키워드 수명주기: 플랜 한도(seoKeywordsPerDomain)가 차면 새 진단의 키워드·자동 순위가 저장되지 않았다.
 * 한도가 모자랄 때 '다시 얻을 수 있는 발견 관측치'만 정리해 자리를 만든다. 지우는 행의 조건(모두 만족):
 *  - 순위 기록(seo_rankings)·월별 수요(seo_demand_points)가 없다 → 이력 손실 없음(둘 다 키워드 삭제 시 cascade)
 *  - 유료 지표(난이도·CPC·광고 경쟁도·광고 가치)가 없다 → 비용 들여 얻은 값은 지키지 않는다
 *  - 예약 행(reservationOnly)이 아니고, 끝나지 않은 작업의 입력(frozen_input) 어디에도 이 키워드 ID 가 없다
 *    (reservedKeywordId·지표 작업 keywordIds 배열 등 키 이름과 무관 — JSON 문자열 값 '"<id>"' 일치, 같은 도메인 감사의 작업만. codex 12-06 HIGH·LOW)
 *  - keepAuditId(이번 진단)에서 다시 관측된 것이 아니고, keepIds 에 들지 않는다
 * 검색량이 낮은 것부터, 오래 갱신되지 않은 것부터 지운다. 소유자 잠금 안에서 호출한다.
 */
export async function reclaimKeywordRoom(
  tx: Prisma.TransactionClient,
  input: { domainId: string; need: number; keepAuditId?: string | null; keepIds?: string[] },
): Promise<number> {
  const need = Math.max(0, Math.floor(input.need));
  if (need === 0) return 0;
  const keepIds = input.keepIds ?? [];
  return tx.$executeRaw`
    WITH victims AS (
      SELECT k.id FROM seo_keywords k
      WHERE k.domain_id = ${input.domainId}
        AND k.reservation_only = false
        AND k.last_audit_id IS DISTINCT FROM ${input.keepAuditId ?? null}
        AND NOT (k.id = ANY(${keepIds}::text[]))
        AND k.difficulty IS NULL AND k.cpc IS NULL AND k.ad_competition IS NULL AND k.ad_value IS NULL
        AND NOT EXISTS (SELECT 1 FROM seo_rankings r WHERE r.keyword_id = k.id)
        AND NOT EXISTS (SELECT 1 FROM seo_demand_points p WHERE p.keyword_id = k.id)
        AND NOT EXISTS (
          SELECT 1 FROM seo_tasks t JOIN seo_audits a ON a.id = t.audit_id
          WHERE a.domain_id = k.domain_id
            AND t.status IN ('pending', 'claimed', 'submitted', 'uncertain')
            AND strpos(t.frozen_input::text, '"' || k.id || '"') > 0)
      ORDER BY COALESCE(k.search_volume, -1) ASC, k.updated_at ASC, k.id
      LIMIT ${need}
      FOR UPDATE SKIP LOCKED
    )
    DELETE FROM seo_keywords k USING victims v WHERE k.id = v.id`;
}
