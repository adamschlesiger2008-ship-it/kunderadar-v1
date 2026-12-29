-- A subscriber cannot self-verify a different branch; direct consent remains
-- bound to the verified legal entity, even if a listing is reassigned a new CVR.
begin;
alter table public.kr_service_listings add column identity_version uuid not null default gen_random_uuid();
-- Existing requests, if any, fail closed for companies; the pilot was empty
-- at migration time. Customers retain their own requests and can close/delete.
alter table public.kr_direct_inquiries add column recipient_identity_version uuid not null default gen_random_uuid();
alter table public.kr_direct_inquiries alter column recipient_identity_version drop default;
-- No insert/update grant for identity_version or recipient_identity_version.
-- The public directory has explicit selected columns and does not expose them.
create or replace function kr_private.start_listing_trial() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_started timestamptz;
begin
 new.identity_version:=case when new.cvr is distinct from old.cvr then gen_random_uuid() else old.identity_version end;
 if not new.public_contact_consent or new.cvr is distinct from old.cvr
   or new.company_name is distinct from old.company_name or new.industry is distinct from old.industry then
  new.approved:=false; new.subscription_until:=null; return new;
 end if;
 if new.approved and not old.approved then
  insert into kr_private.trial_history(cvr,listing_id) values(new.cvr,new.id) on conflict(cvr) do nothing;
  select started_at into v_started from kr_private.trial_history where cvr=new.cvr and listing_id=new.id;
  new.subscription_until:=case when v_started is null then null else v_started+interval '336 hours' end;
 end if;
 return new;
end $$;
create or replace function kr_private.validate_inquiry_recipient() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.customer_id is distinct from auth.uid() or not exists(
  select 1 from public.kr_profiles where user_id=auth.uid() and account_type='person'
 ) then raise exception using errcode='42501',message='Private customer required'; end if;
 select s.company_name,s.identity_version into new.recipient_name,new.recipient_identity_version
 from public.kr_service_listings s
 where s.id=new.listing_id and s.approved and s.public_contact_consent and s.subscription_until>now();
 if not found then raise exception using errcode='42501',message='Recipient not available'; end if;
 return new;
end $$;
revoke all on function kr_private.start_listing_trial(),kr_private.validate_inquiry_recipient() from public,anon,authenticated;
alter policy kr_inquiry_read on public.kr_direct_inquiries using (
 customer_id=(select auth.uid()) or (
 status='open' and share_contact and exists(
 select 1 from public.kr_service_listings s join public.kr_profiles p on p.user_id=s.user_id
 where s.id=kr_direct_inquiries.listing_id and s.user_id=(select auth.uid())
 and s.identity_version=kr_direct_inquiries.recipient_identity_version
 and p.account_type='company' and s.approved and s.public_contact_consent and s.subscription_until>now()
 )));
commit;
