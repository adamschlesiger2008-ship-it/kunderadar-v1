-- PROPOSED ONLY: add optional, company-supplied search data.
-- Install after approval in an isolated Supabase pilot. Existing rows stay null.
-- No reviews are imported, scraped, or represented as verified.
begin;

alter table public.kr_service_listings
  add column if not exists postal_code text,
  add column if not exists hourly_price_dkk_incl_vat integer,
  add column if not exists price_note text,
  add column if not exists review_profile_url text;

alter table public.kr_service_listings
  add constraint kr_listing_postal_v1 check (postal_code is null or postal_code ~ '^[0-9]{4}$'),
  add constraint kr_listing_hourly_price_v1 check (
    hourly_price_dkk_incl_vat is null or hourly_price_dkk_incl_vat between 1 and 100000
  ),
  add constraint kr_listing_price_note_v1 check (price_note is null or char_length(price_note) <= 200),
  add constraint kr_listing_review_link_v1 check (
    review_profile_url is null or
      (char_length(review_profile_url) <= 300 and
        review_profile_url ~ '^https://(dk[.]|www[.])?trustpilot[.]com/review/[a-zA-Z0-9.-]+$')
  );

-- Existing authenticated owner policies decide whose profile can be edited.
-- Do not grant the right to approve a listing or extend its subscription.
grant insert(postal_code,hourly_price_dkk_incl_vat,price_note,review_profile_url),
      update(postal_code,hourly_price_dkk_incl_vat,price_note,review_profile_url)
  on public.kr_service_listings to authenticated;

-- Public callers see only the directory projection, not the underlying owner ID.
-- Keep created_at available to the original public app's sort, and all old
-- directory columns for backward compatibility. Existing authenticated owner
-- queries that select * are unchanged; broader authenticated projection requires
-- a separate account migration.
revoke select on public.kr_service_listings from anon;
revoke select(user_id,cvr) on public.kr_service_listings from anon;
grant select(id,company_name,industry,work_type,description,city,region,contact_email,phone,
  website,approved,subscription_until,created_at,postal_code,hourly_price_dkk_incl_vat,
  price_note,review_profile_url) on public.kr_service_listings to anon;

create view public.kr_directory_v1 with (security_invoker = true) as
select id,company_name,industry,work_type,description,city,region,contact_email,phone,
  website,approved,subscription_until,postal_code,hourly_price_dkk_incl_vat,price_note,
  review_profile_url
from public.kr_service_listings
where approved = true and subscription_until > now();
revoke all on public.kr_directory_v1 from public, anon, authenticated;
grant select on public.kr_directory_v1 to anon,authenticated;
commit;
