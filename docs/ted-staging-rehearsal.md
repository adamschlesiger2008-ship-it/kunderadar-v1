# Offline staging rehearsal — 27 December 2026

**No production SQL executed. No customer publishing, deployment, scheduled import or payment enabled.**

## Rehearsal results
- Frozen TED snapshot: 1,352 classified notices (1,269 eForms; 83 identity-verified legacy held for manual review).
- Local rehearsal with full 542-operation eForms plan: 274 inserts, 230 updates, 38 deadline suppressions.
- 979 -> 1,253 rows inside local transaction; all pending. No metadata changes on existing rows except explicitly planned deadline/CPV fields. Exact local table fingerprint restored after rollback.
- Local tests: 20 Python and 7 PGlite (6 synthetic cases and one full private baseline rehearsal). Earlier 25 Deno tests are covered independently by CI.
- PGlite is an isolated PostgreSQL WASM engine. Six actual baseline fields were reproduced (publication_number, first_seen_at, last_seen_at, review_status, deadlines, cpv_codes); other existing row fields used sentinel values. This is not a Supabase production transaction or proof of every aspect of the production schema.
- The full private data/input and generated SQL are intentionally excluded from GitHub.

## Repeat the synthetic rehearsal
From the repository root:
```sh
python3 -m unittest discover -s tools/ted_xml -v
cd tools/ted_xml/staging_rehearsal
npm ci --ignore-scripts --no-audit --no-fund
npm test
```
CI runs synthetic tests only, without credentials or baseline files. The full local test is opt-in via KUNDERADAR_REHEARSAL_ROOT, containing the authorized private staging.json and final-report-supported.json. Never put those files into the repo or CI artifacts.

## Safety and next gate
The offline generator validates plan scope, legacy exclusion, freshness, privacy, baseline fingerprint, normalized IDs, supported operation shape and transaction postconditions. It outputs SQL ending in ROLLBACK and has no database client or commit mode. Never run the generated rehearsal SQL against the Supabase project.

Before any actual staging write: independently recheck fresh TED snapshot, 83 legacy handling, exact plan and approval/fingerprint, database schema, grants/RLS, triggers and dependencies, production recovery procedure and visibility. Obtain explicit owner permission for the reviewed, one-time data mutation and implement/test the separate execution path. No approval or automatic production release is implied by these results. The frozen plan expires 28 December 2026 at 14:45 Danish time (13:45 UTC); do not reuse after expiry.
