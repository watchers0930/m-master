-- Apply to production only after backup and explicit operator approval.
-- 6-5: 정기 SEO 재진단 주기. NULL = 끔(기본) — 적용만으로는 아무 비용도 쓰지 않는다.
BEGIN;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS seo_reaudit_days integer NULL;
COMMIT;
