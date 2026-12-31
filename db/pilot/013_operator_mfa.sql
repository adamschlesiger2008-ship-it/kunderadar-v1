-- An opt-in administrator MFA latch; no real user is automatically enrolled.
-- Server guards all operator reads and both mutation implementations. Keep
-- verified factors and AAL from managed Auth, not user-editable metadata.
begin;
alter table kr_private.pilot_operators add column mfa_required boolean not null default false;
create function kr_operator_api.security_status() returns table(enabled boolean,mfa_required boolean,verified_totp boolean,aal2 boolean,access_allowed boolean)
language sql stable security definer set search_path='' as $$
 with own_account as (
  select o.enabled,o.mfa_required,
   exists(select 1 from auth.mfa_factors f where f.user_id=o.user_id and f.factor_type='totp' and f.status='verified') as verified_totp,
   coalesce(auth.jwt()->>'aal'='aal2',false) as aal2
  from kr_private.pilot_operators o where o.user_id=auth.uid()
 )
 select a.enabled,a.mfa_required,a.verified_totp,a.aal2,
  a.enabled and (not a.mfa_required and not a.verified_totp or a.verified_totp and a.aal2)
 from own_account a;
$$;
create or replace function kr_operator_api.is_operator() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from kr_operator_api.security_status() s where s.access_allowed);
$$;
create function kr_operator_api.require_mfa() returns boolean
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from kr_private.pilot_operators o where o.user_id=auth.uid() and o.enabled for update;
 if not found or not exists(select 1 from kr_operator_api.security_status() s where s.enabled and s.verified_totp and s.aal2) then
  raise exception using errcode='42501',message='Verified MFA session required';
 end if;
 update kr_private.pilot_operators o set mfa_required=true where o.user_id=auth.uid();
 return true;
end $$;
revoke all on function kr_operator_api.security_status(),kr_operator_api.require_mfa() from public,anon,authenticated;
grant execute on function kr_operator_api.security_status(),kr_operator_api.require_mfa() to authenticated;
create function public.kr_operator_security_v1() returns table(enabled boolean,mfa_required boolean,verified_totp boolean,aal2 boolean,access_allowed boolean)
language sql stable security invoker set search_path='' as $$select * from kr_operator_api.security_status()$$;
create function public.kr_operator_require_mfa_v1() returns boolean
language sql security invoker set search_path='' as $$select kr_operator_api.require_mfa()$$;
revoke all on function public.kr_operator_security_v1(),public.kr_operator_require_mfa_v1() from public,anon,authenticated;
grant execute on function public.kr_operator_security_v1(),public.kr_operator_require_mfa_v1() to authenticated;
-- Existing privileged mutations must also apply the AAL rule, after locking
-- the membership row. All prior checks, audit and idempotency stay unchanged.

create or replace function kr_operator_api.decide(p_listing_id uuid,p_review_version uuid,p_action text,p_reason_code text,p_checks_completed boolean)
returns text language plpgsql security definer set search_path='' as $$
declare v_listing public.kr_service_listings%rowtype; v_status text; v_until timestamptz;
begin
 -- Lock membership during the decision; revocation blocks subsequent calls.
 perform 1 from kr_private.pilot_operators o where o.user_id=auth.uid() and o.enabled for share;
 if not found or not kr_operator_api.is_operator() then raise exception using errcode='42501',message='Operator access required'; end if;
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

create or replace function kr_operator_api.billing_test_action(p_request_id uuid,p_listing_id uuid,p_identity_version uuid,p_action text,p_plan text)
returns text language plpgsql security definer set search_path='' as $$
declare v_listing public.kr_service_listings%rowtype;v_sub kr_private.billing_subscriptions%rowtype;
 v_old kr_private.billing_test_actions%rowtype;v_amount integer;v_result text;v_until timestamptz;
begin
 -- Serialize with the owner-controlled go-live switch and role deactivation.
 perform 1 from kr_private.billing_config c where c.singleton and not c.customer_mode for share;
 if not found then raise exception using errcode='42501',message='Test billing disabled in customer mode'; end if;
 perform 1 from kr_private.pilot_operators o where o.user_id=auth.uid() and o.enabled for share;
 if not found or not kr_operator_api.is_operator() then raise exception using errcode='42501',message='Operator access required'; end if;
 if p_request_id is null or p_listing_id is null or p_identity_version is null or p_action is null
 or p_action not in ('start','renew','past_due','cancel') or (p_action='start' and p_plan is null) or (p_action<>'start' and p_plan is not null)
 then raise exception using errcode='22023',message='Invalid test action'; end if;
 select * into v_listing from public.kr_service_listings s where s.id=p_listing_id for update;
 if not found or v_listing.user_id=auth.uid() or v_listing.identity_version is distinct from p_identity_version
 then raise exception using errcode='42501',message='Listing not available for simulation'; end if;
 select * into v_old from kr_private.billing_test_actions where request_id=p_request_id;
 if found then
  if v_old.listing_id=p_listing_id and v_old.identity_version=p_identity_version and v_old.operator_id=auth.uid()
  and v_old.action=p_action and v_old.plan_code is not distinct from p_plan then return v_old.result; end if;
  raise exception using errcode='22023',message='Request ID cannot be reused';
 end if;
 select * into v_sub from kr_private.billing_subscriptions where mode='test' and listing_id=p_listing_id and identity_version=p_identity_version for update;
 if p_action='start' then
  select p.monthly_price_ore into v_amount from kr_private.billing_plans p where p.code=p_plan;
  if not found or (v_sub.id is not null and v_sub.status='active' and v_sub.paid_until>now())
  then raise exception using errcode='22023',message='Cancel or choose eligible test subscription'; end if;
  insert into kr_private.billing_subscriptions(listing_id,identity_version,company_name,cvr,mode,plan_code,monthly_amount_ore,status,paid_until)
  values(v_listing.id,v_listing.identity_version,v_listing.company_name,v_listing.cvr,'test',p_plan,v_amount,'active',now()+interval '1 month')
  on conflict(mode,listing_id,identity_version) do update set company_name=excluded.company_name,plan_code=excluded.plan_code,
   monthly_amount_ore=excluded.monthly_amount_ore,status='active',paid_until=excluded.paid_until,updated_at=now()
  returning * into v_sub;
  insert into kr_private.billing_receipts(subscription_id,plan_code,amount_ex_vat_ore,provider_event_ref)
  values(v_sub.id,v_sub.plan_code,v_sub.monthly_amount_ore,'test:'||p_request_id::text);
  v_result:='paying';
 elsif p_action='renew' then
  if v_sub.id is null or v_sub.status not in ('active','past_due') then raise exception using errcode='22023',message='No renewable test subscription'; end if;
  v_until:=greatest(now(),coalesce(v_sub.paid_until,now()))+interval '1 month';
  update kr_private.billing_subscriptions set status='active',paid_until=v_until,updated_at=now() where id=v_sub.id;
  insert into kr_private.billing_receipts(subscription_id,plan_code,amount_ex_vat_ore,provider_event_ref)
  values(v_sub.id,v_sub.plan_code,v_sub.monthly_amount_ore,'test:'||p_request_id::text);
  v_result:='paying';
 elsif p_action='past_due' then
  if v_sub.id is null or v_sub.status<>'active' then raise exception using errcode='22023',message='No active test subscription'; end if;
  update kr_private.billing_subscriptions set status='past_due',updated_at=now() where id=v_sub.id;
  v_result:='past_due';
 else
  if v_sub.id is null or v_sub.status not in ('active','past_due') then raise exception using errcode='22023',message='No active test subscription'; end if;
  update kr_private.billing_subscriptions set status='canceled',updated_at=now() where id=v_sub.id;
  v_result:='former';
 end if;
 insert into kr_private.billing_test_actions(request_id,listing_id,identity_version,operator_id,action,plan_code,result)
 values(p_request_id,p_listing_id,p_identity_version,auth.uid(),p_action,p_plan,v_result);
 return v_result;
end $$;
commit;
