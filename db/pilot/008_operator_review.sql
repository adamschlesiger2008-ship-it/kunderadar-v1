-- Pilot operator review, no operator accounts granted by this migration.
-- Private functions with narrow projections, checked membership, stale-review
-- protection, and an append-only audit log. No customer contacts are exposed.
begin;
create schema kr_operator_api;
revoke all on schema kr_operator_api from public,anon,authenticated;
grant usage on schema kr_operator_api to authenticated;

create table kr_private.pilot_operators (
 user_id uuid primary key references auth.users(id) on delete cascade,
 enabled boolean not null default true,
 granted_at timestamptz not null default now()
);
create table kr_private.listing_review_log (
 id bigint generated always as identity primary key,
 listing_id uuid not null,
 review_version uuid not null,
 operator_id uuid references auth.users(id) on delete set null,
 action text not null check(action in ('approve','request_changes','revoke')),
 reason_code text not null check(reason_code in ('verified','cvr_mismatch','contact_unverified','branch_unclear','profile_incomplete','duplicate_cvr','verification_invalid','other')),
 reviewed_at timestamptz not null default now()
);
alter table kr_private.pilot_operators enable row level security;
alter table kr_private.listing_review_log enable row level security;
revoke all on kr_private.pilot_operators,kr_private.listing_review_log from public,anon,authenticated;
create index kr_listing_review_latest_idx on kr_private.listing_review_log(listing_id,review_version,id desc);
alter table public.kr_service_listings add column review_version uuid not null default gen_random_uuid();

create function kr_private.bump_listing_review_version() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if row(new.company_name,new.cvr,new.industry,new.work_type,new.description,new.city,new.region,
        new.contact_email,new.phone,new.website,new.public_contact_consent,new.postal_code,
        new.hourly_price_dkk_incl_vat,new.price_note,new.review_profile_url)
 is distinct from row(old.company_name,old.cvr,old.industry,old.work_type,old.description,old.city,old.region,
        old.contact_email,old.phone,old.website,old.public_contact_consent,old.postal_code,
        old.hourly_price_dkk_incl_vat,old.price_note,old.review_profile_url) then
  new.review_version:=gen_random_uuid();
 else new.review_version:=old.review_version;
 end if;
 return new;
end $$;
revoke all on function kr_private.bump_listing_review_version() from public,anon,authenticated;
create trigger kr_bump_listing_review before update on public.kr_service_listings
 for each row execute function kr_private.bump_listing_review_version();

-- Internal only. The selecting definer checks membership before exposing
-- any projected row. The view itself has no API role grants.
create view kr_private.operator_review_queue with (security_invoker=true) as
select s.id,s.user_id,s.review_version,s.company_name,s.cvr,s.industry,s.work_type,s.description,s.city,s.region,
 s.contact_email,s.phone,s.website,s.postal_code,s.hourly_price_dkk_incl_vat,s.price_note,s.review_profile_url,
 s.public_contact_consent,s.approved,s.subscription_until,s.created_at,
 case when not s.public_contact_consent then 'withdrawn'
      when s.approved and s.subscription_until>now() then 'active'
      when s.approved then 'expired'
      when l.action='request_changes' then 'changes_requested'
      when l.action='revoke' then 'revoked'
      when t.cvr is not null and (t.listing_id<>s.id or t.started_at+interval '336 hours'<=now()) then 'trial_unavailable'
      else 'pending' end::text as review_status,
 l.reason_code,l.reviewed_at
from public.kr_service_listings s
left join lateral (select action,reason_code,reviewed_at from kr_private.listing_review_log
 where listing_id=s.id and review_version=s.review_version order by id desc limit 1) l on true
left join kr_private.trial_history t on t.cvr=s.cvr;
revoke all on kr_private.operator_review_queue from public,anon,authenticated;

create function kr_operator_api.is_operator() returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(select 1 from kr_private.pilot_operators o where o.user_id=auth.uid() and o.enabled);
$$;

create function kr_operator_api.review_queue() returns table(
 id uuid,review_version uuid,company_name text,cvr text,industry text,work_type text,description text,city text,region text,
 contact_email text,phone text,website text,postal_code text,hourly_price_dkk_incl_vat integer,price_note text,review_profile_url text,
 public_contact_consent boolean,approved boolean,subscription_until timestamptz,created_at timestamptz,review_status text,reason_code text,reviewed_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if not kr_operator_api.is_operator() then raise exception using errcode='42501',message='Operator access required'; end if;
 return query select q.id,q.review_version,q.company_name,q.cvr,q.industry,q.work_type,q.description,q.city,q.region,
 q.contact_email,q.phone,q.website,q.postal_code,q.hourly_price_dkk_incl_vat,q.price_note,q.review_profile_url,q.public_contact_consent,
 q.approved,q.subscription_until,q.created_at,q.review_status,q.reason_code,q.reviewed_at
 from kr_private.operator_review_queue q where q.user_id<>auth.uid()
 order by case q.review_status when 'pending' then 0 when 'changes_requested' then 1 when 'trial_unavailable' then 2 when 'active' then 3 else 4 end,q.created_at desc,q.id limit 100;
end $$;

create function kr_operator_api.review_counts() returns table(review_status text,total bigint)
language plpgsql stable security definer set search_path='' as $$
begin
 if not kr_operator_api.is_operator() then raise exception using errcode='42501',message='Operator access required'; end if;
 return query select q.review_status,count(*) from kr_private.operator_review_queue q
 where q.user_id<>auth.uid() group by q.review_status order by q.review_status;
end $$;

create function kr_operator_api.my_review() returns table(review_status text,reason_code text,reviewed_at timestamptz)
language sql stable security definer set search_path='' as $$
 select q.review_status,q.reason_code,q.reviewed_at from kr_private.operator_review_queue q
 where q.user_id=auth.uid();
$$;

create function kr_operator_api.decide(p_listing_id uuid,p_review_version uuid,p_action text,p_reason_code text,p_checks_completed boolean)
returns text language plpgsql security definer set search_path='' as $$
declare v_listing public.kr_service_listings%rowtype; v_status text; v_until timestamptz;
begin
 -- Lock membership during the decision; revocation blocks subsequent calls.
 perform 1 from kr_private.pilot_operators o where o.user_id=auth.uid() and o.enabled for share;
 if not found then raise exception using errcode='42501',message='Operator access required'; end if;
 if p_listing_id is null or p_review_version is null or p_action is null or p_reason_code is null
 or p_action not in ('approve','request_changes','revoke') then
  raise exception using errcode='22023',message='Invalid review decision';
 end if;
 select * into v_listing from public.kr_service_listings s where s.id=p_listing_id for update;
 if not found or v_listing.user_id=auth.uid() then raise exception using errcode='42501',message='Listing not available for review'; end if;
 if v_listing.review_version is distinct from p_review_version then raise exception using errcode='40001',message='Review changed; refresh'; end if;
 select q.review_status into v_status from kr_private.operator_review_queue q where q.id=p_listing_id;
 if p_action='approve' then
  if p_reason_code<>'verified' or p_checks_completed is distinct from true or v_status<>'pending' or not v_listing.public_contact_consent
  then raise exception using errcode='22023',message='Profile not eligible for approval'; end if;
  -- Trigger from baseline owns trial duration. Do not write a new expiry.
  update public.kr_service_listings set approved=true where id=p_listing_id returning subscription_until into v_until;
  if v_until is null or v_until<=now() then raise exception using errcode='22023',message='Trial unavailable'; end if;
 elsif p_action='request_changes' then
  if v_status not in ('pending','trial_unavailable') or p_reason_code not in ('cvr_mismatch','contact_unverified','branch_unclear','profile_incomplete','duplicate_cvr','other')
  then raise exception using errcode='22023',message='Invalid change request'; end if;
 elsif p_action='revoke' then
  if not v_listing.approved or p_reason_code not in ('verification_invalid','cvr_mismatch','contact_unverified','branch_unclear','duplicate_cvr','other')
  then raise exception using errcode='22023',message='Invalid revoke'; end if;
  update public.kr_service_listings set approved=false,subscription_until=null where id=p_listing_id;
 end if;
 insert into kr_private.listing_review_log(listing_id,review_version,operator_id,action,reason_code)
 values(p_listing_id,p_review_version,auth.uid(),p_action,p_reason_code);
 return case p_action when 'approve' then 'active' when 'request_changes' then 'changes_requested' else 'revoked' end;
end $$;
-- Privileged routines live only in an unexposed schema. The wrappers below
-- run with invoker privileges; underlying functions check the caller each time.
revoke all on all functions in schema kr_operator_api from public,anon,authenticated;
grant execute on function kr_operator_api.is_operator(),kr_operator_api.review_queue(),kr_operator_api.review_counts(),
 kr_operator_api.my_review(),kr_operator_api.decide(uuid,uuid,text,text,boolean) to authenticated;

create function public.kr_is_operator_v1() returns boolean
language sql stable security invoker set search_path='' as $$select kr_operator_api.is_operator()$$;
create function public.kr_operator_queue_v1() returns table(
 id uuid,review_version uuid,company_name text,cvr text,industry text,work_type text,description text,city text,region text,
 contact_email text,phone text,website text,postal_code text,hourly_price_dkk_incl_vat integer,price_note text,review_profile_url text,
 public_contact_consent boolean,approved boolean,subscription_until timestamptz,created_at timestamptz,review_status text,reason_code text,reviewed_at timestamptz)
language sql stable security invoker set search_path='' as $$select * from kr_operator_api.review_queue()$$;
create function public.kr_operator_counts_v1() returns table(review_status text,total bigint)
language sql stable security invoker set search_path='' as $$select * from kr_operator_api.review_counts()$$;
create function public.kr_my_listing_review_v1() returns table(review_status text,reason_code text,reviewed_at timestamptz)
language sql stable security invoker set search_path='' as $$select * from kr_operator_api.my_review()$$;
create function public.kr_operator_decide_v1(p_listing_id uuid,p_review_version uuid,p_action text,p_reason_code text,p_checks_completed boolean)
returns text language sql security invoker set search_path='' as $$
 select kr_operator_api.decide(p_listing_id,p_review_version,p_action,p_reason_code,p_checks_completed)
$$;
revoke all on function public.kr_is_operator_v1(),public.kr_operator_queue_v1(),public.kr_operator_counts_v1(),
 public.kr_my_listing_review_v1(),public.kr_operator_decide_v1(uuid,uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function public.kr_is_operator_v1(),public.kr_operator_queue_v1(),public.kr_operator_counts_v1(),
 public.kr_my_listing_review_v1(),public.kr_operator_decide_v1(uuid,uuid,text,text,boolean) to authenticated;
commit;
