-- 추가 전용. 기존 테이블·행 무변경. 롤백: DROP TABLE marketing_external_activities;
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE IF NOT EXISTS "marketing_external_activities" (
  "id" TEXT NOT NULL,
  "owner_id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "activity_date" DATE NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "marketing_external_activities_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "marketing_ext_act_kind_ck" CHECK ("kind" IN ('blog','press','ad','other')),
  CONSTRAINT "marketing_ext_act_title_ck" CHECK (char_length("title") BETWEEN 1 AND 200),
  CONSTRAINT "marketing_ext_act_url_ck" CHECK (char_length("url") <= 2000 AND "url" ~ '^https?://')
);
CREATE UNIQUE INDEX IF NOT EXISTS "marketing_ext_act_owner_date_kind_url_uq"
  ON "marketing_external_activities"("owner_id","activity_date","kind","url");
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'marketing_ext_act_owner_id_fkey'
                AND conrelid = '"marketing_external_activities"'::regclass) THEN
  ALTER TABLE "marketing_external_activities" ADD CONSTRAINT "marketing_ext_act_owner_id_fkey"
    FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
 END IF;
END $$;
COMMIT;
