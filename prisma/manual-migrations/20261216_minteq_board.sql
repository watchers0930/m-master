-- 20261216_minteq_board.sql — 전환 추적 검증 기준·성과 동기화 시각 + 실행 보드 승인 기록(minteq 설계 §2.1, 추가 전용: 컬럼 2개·새 테이블·인덱스·FK만, 기존 컬럼 무변경)
-- 생성: prisma migrate diff --from-schema-datamodel <95fc53f schema> --to-schema-datamodel prisma/schema.prisma --script 결과를 재실행 안전하게 감쌈.
-- 시각 컬럼은 이 레포 표준(Prisma DateTime = TIMESTAMP(3), UTC 벽시각 — lib/sql-time.ts)을 따른다(설계 초안의 timestamptz 대신 ad_accounts 기존 시각 컬럼과 같은 형).
-- 기존 계정의 tracking_basis_at 백필 없음(설계 §9 D2: NULL = '미확인'. 다음 공통키·채널·키 저장이나 첫 installed 확인 때부터 기준이 생긴다).
-- action_reviews FK: 소유자 ON DELETE RESTRICT(다른 광고 테이블과 같다), 도메인 ON DELETE CASCADE(도메인 삭제 시 함께 삭제).
-- 롤백: DROP TABLE action_reviews; ALTER TABLE ad_accounts DROP COLUMN tracking_basis_at, DROP COLUMN stats_synced_at; (기존 기능은 새 컬럼을 읽지 않는다)
-- 적용은 대장 승인 후, 백업 뒤. db push 금지.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE "ad_accounts" ADD COLUMN IF NOT EXISTS "tracking_basis_at" TIMESTAMP(3);
ALTER TABLE "ad_accounts" ADD COLUMN IF NOT EXISTS "stats_synced_at" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "action_reviews" (
    "id" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "domain_id" TEXT,
    "item_key" TEXT NOT NULL,
    "action_type" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "preview_hash" TEXT NOT NULL,
    "evidence_hash" TEXT NOT NULL,
    "preview" JSONB NOT NULL,
    "baseline" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'executing',
    "result_ref" JSONB,
    "fail_code" TEXT,
    "approved_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "executed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "action_reviews_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "action_reviews_owner_idem_uq" ON "action_reviews"("owner_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "action_reviews_owner_domain_idx" ON "action_reviews"("owner_id", "domain_id", "created_at" DESC, "id");
CREATE INDEX IF NOT EXISTS "action_reviews_owner_item_idx" ON "action_reviews"("owner_id", "item_key", "created_at" DESC);

DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'action_reviews_owner_id_fkey' AND conrelid = '"action_reviews"'::regclass) THEN
  ALTER TABLE "action_reviews" ADD CONSTRAINT "action_reviews_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
 END IF;
END $$;

DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'action_reviews_domain_id_fkey' AND conrelid = '"action_reviews"'::regclass) THEN
  ALTER TABLE "action_reviews" ADD CONSTRAINT "action_reviews_domain_id_fkey" FOREIGN KEY ("domain_id") REFERENCES "domains"("id") ON DELETE CASCADE ON UPDATE CASCADE;
 END IF;
END $$;

COMMIT;
