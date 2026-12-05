-- Read-only deployment gate. Run against the deployment's target DB with:
-- psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f prisma/content-fact-guard-predeploy.sql
-- A missing/incompatible column must stop deployment; never fall back to unchecked content.
BEGIN READ ONLY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'contents'
      AND column_name = 'fact_check' AND data_type = 'jsonb' AND is_nullable = 'YES'
  ) THEN
    RAISE EXCEPTION 'Deployment blocked: apply prisma/manual-migrations/20261204_content_fact_guard.sql first (contents.fact_check must be nullable jsonb)';
  END IF;
END $$;
COMMIT;
