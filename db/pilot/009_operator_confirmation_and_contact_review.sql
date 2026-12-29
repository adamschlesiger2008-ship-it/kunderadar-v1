-- Require an explicit server-side revoke confirmation and re-review changes
-- to operator-verified contact and location data. Do not extend trials.
begin;
create or replace function kr_private.start_listing_trial() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_started timestamptz;
begin
 new.identity_version:=case when new.cvr is distinct from old.cvr then gen_random_uuid() else old.identity_version end;
 if not new.public_contact_consent or new.cvr is distinct from old.cvr
   or new.company_name is distinct from old.company_name or new.industry is distinct from old.industry
   or new.contact_email is distinct from old.contact_email or new.phone is distinct from old.phone
   or new.website is distinct from old.website or new.city is distinct from old.city
   or new.region is distinct from old.region or new.postal_code is distinct from old.postal_code then
  new.approved:=false; new.subscription_until:=null; return new;
 end if;
 if new.approved and not old.approved then
  insert into kr_private.trial_history(cvr,listing_id) values(new.cvr,new.id) on conflict(cvr) do nothing;
  select started_at into v_started from kr_private.trial_history where cvr=new.cvr and listing_id=new.id;
  new.subscription_until:=case when v_started is null then null else v_started+interval '336 hours' end;
 end if;
 return new;
end $$;
create or replace function kr_operator_api.decide(p_listing_id uuid,p_review_version uuid,p_action text,p_reason_code text,p_checks_completed boolean)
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
  if p_checks_completed is distinct from true or not v_listing.approved or p_reason_code not in ('verification_invalid','cvr_mismatch','contact_unverified','branch_unclear','duplicate_cvr','other')
  then raise exception using errcode='22023',message='Invalid revoke'; end if;
  update public.kr_service_listings set approved=false,subscription_until=null where id=p_listing_id;
 end if;
 insert into kr_private.listing_review_log(listing_id,review_version,operator_id,action,reason_code)
 values(p_listing_id,p_review_version,auth.uid(),p_action,p_reason_code);
 return case p_action when 'approve' then 'active' when 'request_changes' then 'changes_requested' else 'revoked' end;
end $$;

revoke all on function kr_private.start_listing_trial() from public,anon,authenticated;
revoke all on function kr_operator_api.decide(uuid,uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function kr_operator_api.decide(uuid,uuid,text,text,boolean) to authenticated;
commit;
