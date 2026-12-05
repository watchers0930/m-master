-- Apply to production only after backup and explicit operator approval.
-- Nullable: existing drafts remain untouched; missing historical evidence is not fabricated.
BEGIN;
ALTER TABLE contents ADD COLUMN IF NOT EXISTS fact_check jsonb NULL;
COMMIT;
