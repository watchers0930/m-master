-- Apply to production only after backup and explicit operator approval.
-- 4.5단계: 광고 계정별 네이버 전환 추적 공통키·전환 유형·설치 확인 결과. 모두 비어 있는 값으로 시작한다(기존 동작 불변).
BEGIN;
ALTER TABLE ad_accounts ADD COLUMN IF NOT EXISTS wcs_key text NULL;
ALTER TABLE ad_accounts ADD COLUMN IF NOT EXISTS conversion_types jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE ad_accounts ADD COLUMN IF NOT EXISTS tracking_check jsonb NULL;
COMMIT;
