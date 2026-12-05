# GA4 pipeline schema

`prisma/schema.prisma` is the canonical schema and a regular file. Default
`npx prisma validate` and `npx prisma generate` work without package changes.

Apply the reviewed SQL in `manual-migrations/20261104_ga4_pipeline.sql` before deployment.
Do not use `db:push` / `prisma db push` in production: Prisma does not model the
partial unique index `publish_claims_active_uq` and may remove it.

The blog worker must implement pending → verify → publish → complete/fail with
claimToken and `x-blog-worker-protocol: claim-v1` on pending requests (the scripts worker implements it).
One worker deployment = one owner (one Naver session): every worker request carries `x-blog-worker-owner`
(workflow repo variable `BLOG_PUBLISH_OWNER_ID`), which must be in `BLOG_PUBLISH_OWNER_IDS`; the server only issues,
verifies and records that owner's claims. pending/verify obey the blog-only switch `BLOG_PUBLISH_ENABLED`
(503 `publish_paused` when not `true`), independent of `PIPELINE_AUTOMATION_ENABLED` (auto generation);
complete/fail are always accepted so a post that already happened is still recorded.
A GA4 property (and stream) can be bound by only one owner (`ga4_property_bound`), since the service account is shared.
Realtime requires an operator configured web stream ID (`bindGa4({stream: ...})`);
a missing stream returns unavailable rather than an unscoped property total.

## Content fact guard: required deployment order

The Prisma client selects `contents.fact_check` on detail, edit, review and publish
locking paths. Deploying the new client before DDL breaks those paths.

1. Back up the target production database and confirm the backup succeeded.
2. Apply `prisma/manual-migrations/20261204_content_fact_guard.sql` to that same
   database using the approved manual migration procedure. Do not use `db push`.
3. Immediately before deployment, run the read-only schema gate with the target
   database connection supplied by the operator's environment:

   ```sh
   psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f prisma/content-fact-guard-predeploy.sql
   ```

   This checks `information_schema.columns` for a nullable JSONB column and fails
   the command if it is missing or incompatible. A nonzero exit blocks deployment.
4. Deploy only after the gate succeeds. Verify content detail, edit and review.

The migration is additive and idempotent. For an application rollback, leave the
nullable column in place. This repository's current deploy workflow does not run
database migrations or this gate: the release operator must complete steps 1–3
before triggering it. The SQL filename above is the actual migration filename.
