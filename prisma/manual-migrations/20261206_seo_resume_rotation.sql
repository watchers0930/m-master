-- Apply to production only after backup and explicit operator approval.
-- 6-9: SEO 재개 크론 회전 기준. Nullable — 기존 감사는 NULL(가장 먼저 집힘)로 시작하고 첫 시도 때 채워진다.
BEGIN;
ALTER TABLE seo_audits ADD COLUMN IF NOT EXISTS resume_attempted_at TIMESTAMP(3) NULL;
COMMIT;
