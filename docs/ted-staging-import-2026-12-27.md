# One-time authorized private staging import — 27 December 2026

Owner explicitly authorized the one-time mutation of public.kr_ted_notices, with no customer visibility, scheduler, payments or deployment. This is a historical record, not a runbook to repeat the operation.

## Verification
- New TED search of all five cohorts returned identical IDs and selected metadata to the frozen snapshot (834 ACTIVE, 1,026 ALL, 51 buyer fallback, 258 older, 17 older buyer). 1,352 unique classified notices, 83 legacy held out. No planned deadlines expired at execution. The original snapshot remains time-bounded and is not a permanent active feed.
- Precheck: 979 pending, full row fingerprint ed242bf75f28a13526f50acee9303cd3; no enabled user triggers, inbound foreign keys, direct client privileges, staging-dependent SQL views/functions or cron jobs.
- A limited before-image (six fields on existing rows, enough to reverse this precise mutation) and guarded recovery script are saved privately with the owner, not in GitHub. Not a full DB backup.
- Local PGlite test: dry-run intentional exception, same local fingerprint; actual one-statement commit, repeated attempt blocked, exact rollback/undo restored the original fingerprint. Existing columns beyond the six baseline fields used sentinels. Source: tools/ted_xml/prepare_authorized_staging.py and staging_rehearsal/staging.test.mjs. This one-time generator has fixed operation counts, digest check, no DB client and is not a scheduler.
- Live dry run: deliberate KUNDERADAR_DRY_RUN_OK_542_ROLLED_BACK exception after every guard/postcondition passed; subsequent SELECT returned original 979 rows and identical original fingerprint.
- Live commit: one atomic DO statement; 274 inserts, 230 updates, 38 suppressions, 542 total. No schema changes and no changes to other tables. SQL guards checked protected existing fields and exact unchanged rows, including no normalized duplicates.
- Independent readback: 274/274 inserts, 230/230 updates, 38/38 suppressions exactly matched the planned fields. 1,253 rows, 1,253 pending, zero verified, zero excluded, 1,253 distinct normalized IDs. Full post fingerprint d164a8bdc9bbe3d82b2e1bef5507c7f8. 507 rows have a future deadline field; this is not a verified list of 507 open tenders.
- Postcheck: RLS enabled, anon/authenticated direct reads false, cron jobs zero. No customer publication, Stripe charge, Edge Function deployment, main merge, alert or scheduled import.

## Next gate
83 legacy notices remain manual. Validate a selected modern candidate subset (especially actual lot deadlines, DK performance geography, superseded versions, buyer fallback), establish a tested subscriber read path distinct from the static feed/v5, and agree handover before enabling automated import/alerts. Never replay this batch: the baseline fingerprint has changed. If recovery is required, use the private exact post-fingerprint guarded undo only after explicit authorization and a fresh verification; stop if data changed.
