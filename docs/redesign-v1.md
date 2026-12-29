# KundeRadar redesign · branch preview

**Opdatering 29. december 2026:** se [pilot-live-status.md](pilot-live-status.md) for det nye isolerede pilotprojekt og faktiske kontoflow. Beskrivelsen nedenfor dokumenterer den oprindelige designversion fra 28. december; den oprindelige offentlige app er stadig ikke ændret.
The original public app is preserved. Open **/redesign/** on the protected Cloudflare
preview deployment for `kunderadar-redesign-v1`, not the production domain. The
root continues to use the existing website. All old TED, Auth and marketplace
files stay untouched.

## What this implementation contains
- Seven hash-routed screens matching the approved navy/green concept: home, company
  search, profile, job creation, opportunities, pricing and company dashboard.
- Responsive shared design tokens, offline self-hosted WebP photo, semantic labels
  and keyboard focus.
- Original three fictional carpenter profiles, plus explicitly fictional examples
  of other requested branches. Filters and sorting operate on these examples.
- Explicit real-directory mode: anonymous GET only against existing
  `kr_service_listings`. Select only published profile fields, request approved and
  currently subscribed records, reject non-active responses defensively. RLS
  remains authoritative. No synthetic price, distance, CVR verification or reviews
  appear on real profiles. Unknown prices are shown as contact-for-price; postcode
  matching only works where actual data contains the postcode. At most 500 records.
- Job preview is local and non-persistent; no publishing, checkout, emails, auth
  changes or production database writes. Existing account can be opened separately.
- New generated photo is a provisional original architectural photograph used in
  the two visual reference locations. It is not the previous chat's exact photos
  and must not be used as evidence of actual company work; replace after approval.
- 299 DKK introductory monthly price, 14 days free without card, 12 month price
  guarantee; future plans 199/399/799 DKK. All excl. VAT; no purchase button.

## Security / release gates
The branch and original repository are public code: do not commit credentials,
customer records, raw XML, private staging recovery or real private job data. The
Cloudflare Access rule must remain in effect; a noindex header is not access control.
`_headers` restricts the redesign path only. The existing public static tender
file remains unchanged; do not treat public static data as a paid entitlement.

The current data schema supports active/approved listings, but does not yet
contain price, rating, coordinates, portfolio or genuine branch radius fields.
The new directory therefore does not invent these. Before public launch: agree
on secure public projection and server-side approved profile data, verification
and subscriptions, full auth/2 user test, private jobs/contacts and consent flow,
fresh verified TED snapshot, dashboard statistics and Stripe test-mode workflow.

The preview HTML does not import the previous account's token, use localStorage,
or call any write endpoint. Existing account is a link to the original code
on this branch, not an integrated or tested redesign login.

## Test and deployment
`node --test tests/redesign/model.test.mjs` tests filtering, untrusted data,
public read filters, missing data, URL safety and form validation. The separate
browser test visits 7 routes at 320, 390, 768 and 1440 widths; validates user
flows and mocks the real read response/failure without any production writes.
The workflow runs on redesign changes, uses no production secrets, and uploads
synthetic screenshots for review. Review the run status before claiming results.

The opt-in `node scripts/build-pages.mjs` creates a strict `dist/` containing
only the existing site and redesign assets. This is intentionally not activated in
Cloudflare yet: changing root output globally affects production. Existing files
and legacy public feed are included for compatibility. Validate all legacy routes
and separately approve moving production build command/output to the allowlist.
