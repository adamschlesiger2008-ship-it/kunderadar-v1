# Internal dashboard quality review — 27 December 2026

No changes to production, login, payment, scheduling, public feed, database rows or access controls. The 1,253 staging rows are still pending. This review is deliberately not customer approval.

## Data quality
- 506 modern candidates in the frozen report; 147 selected by a conservative report filter: current ACTIVE/ALL scope, direct performance geography, exactly one candidate lot, tender (not participation/expression) deadline, not DPS, single DK region, one main CPV. Other candidates remain unassessed in this preview, including 83 legacy notices already isolated.
- All 147 selected IDs located in the production staging table via SELECT only. Independent Python XML parsing and database comparison then passed 131. Held 16: 10 multiple/missing buyer identities, 5 missing/ambiguous Danish title/description, 1 ambiguous deadline offset. No guessed buyer, region or deadline.
- 131 pending preview rows: Hovedstaden 62, Syddanmark 26, Midtjylland 22, Sjælland 11, Nordjylland 10. Exact UTC tender deadline, Danish rendering, direct TED link, XML title/description/issuer, main CPV and lot identifier. Categories are deliberately broad labels from primary CPV; not a full industry taxonomy. No city guessed from buyer address. One row per publication for this narrow preview.
- Original snapshot valid until 28 December 2026 14:45 Danish time. It is not a permanent source of active tenders.

## Rehearsal and preview
```sh
python3 -m unittest discover -s tools/ted_xml -v
node --test tools/ted_xml/dashboard_preview/review-feed.test.mjs
python3 tools/ted_xml/build_review_feed.py PRIVATE_REPORT PRIVATE_DB_EXTRACT PRIVATE_XML_CACHE PRIVATE_FEED
python3 tools/ted_xml/dashboard_preview/serve.py PRIVATE_FEED
```
Only localhost with an explicit file allowlist; no credentials; no real data, baseline, generated HTML snapshot or feed committed to GitHub. Preview uses existing data.js validator plus strict review-only contract and exact UTC expiry. No connection to auth.js, Stripe, alerts or public opportunities.json. Never deploy this private feed as a static public file. A private standalone HTML snapshot is saved for owner inspection, expiring automatically as a display (the file itself remains accessible locally).

Tests: 27 Python unit tests, 5 Node adapter tests; actual adapter returned 131 rows and 22 in Midtjylland; HTTP allowlist returned 200 for six expected endpoints, 404 for private baseline route and 403 for foreign Host header. Standalone JS syntax verified and embedded dataset parsed as 131. A real Chromium rendering test could not run because the local Chromium executable was missing; no pixel/mobile or real authenticated browser testing is claimed.

## Next gate
Manually inspect representative TED originals and operational criteria before any `verified` status. Design a separate authenticated subscriber read path that enforces approved current snapshot, exact future deadlines, verified status and server-side entitlement. Protect staging, reject expired snapshots and never fall back silently to the old static feed. Verify login, cross-account isolation and subscription status. Separate cutover required.
