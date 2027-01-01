-- Closed pilot invitation expansion. The exact same Edge reservation and
-- finish calls work for private customers and companies, with role determined
-- only by the operator's server-side invitation. Old company RPCs remain valid.
-- No public signup, mail delivery, payments or real invitations.
begin;
alter table kr_private.company_invites add column account_type text not null default 'company'
 check(account_type in ('company','person'));

create function kr_invite_api.create_typed_invite(p_id uuid,p_email text,p_recipient_name text,p_code_hash text,p_delivery_confirmed boolean,p_account_type text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_email text:=lower(btrim(p_email));v_name text:=btrim(p_recipient_name);v_old kr_private.company_invites%rowtype;
begin
 perform kr_invite_api.operator_guard();
 if p_id is null or p_account_type is null or p_account_type not in ('company','person') or p_delivery_confirmed is distinct from true or v_email is null or char_length(v_email)>254
 or v_email!~'^[^[:space:]@<>]+@[^[:space:]@<>]+[.][^[:space:]@<>]+$'
 or v_name is null or char_length(v_name) not between 2 and 160
 or p_code_hash is null or p_code_hash!~'^[0-9a-f]{64}$' then
  raise exception using errcode='22023',message='Invalid invitation';
 end if;
 -- Serialize issuance to keep one open invitation per email and a bounded pilot.
 perform pg_catalog.pg_advisory_xact_lock(140152026);
 select * into v_old from kr_private.company_invites i where i.id=p_id;
 if found then
  if v_old.account_type=p_account_type and v_old.email=v_email and v_old.company_name=v_name and v_old.code_hash=p_code_hash
   and v_old.revoked_at is null and v_old.redeemed_at is null and v_old.expires_at>now() then return v_old.id;end if;
  raise exception using errcode='22023',message='Invitation request already used';
 end if;
 if exists(select 1 from kr_private.company_invites i where i.email=v_email and i.revoked_at is null and i.redeemed_at is null and i.expires_at>now())
 or exists(select 1 from auth.users u where lower(u.email)=v_email and (
   exists(select 1 from kr_private.pilot_operators o where o.user_id=u.id)
   or exists(select 1 from public.kr_profiles p where p.user_id=u.id))) then
  raise exception using errcode='22023',message='Email unavailable for a new pilot invitation';
 end if;
 if (select count(*) from kr_private.company_invites i where i.revoked_at is null and i.redeemed_at is null and i.expires_at>now())>=20 then
  raise exception using errcode='22023',message='Pilot invitation limit reached';
 end if;
 insert into kr_private.company_invites(id,email,company_name,code_hash,created_by,account_type) values(p_id,v_email,v_name,p_code_hash,auth.uid(),p_account_type);
 return p_id;
end $$;

-- Keep the existing v1 RPC company-only for old preview clients and tests.
create or replace function kr_invite_api.create_invite(p_id uuid,p_email text,p_company_name text,p_code_hash text,p_delivery_confirmed boolean)
returns uuid language sql security definer set search_path='' as $$
 select kr_invite_api.create_typed_invite(p_id,p_email,p_company_name,p_code_hash,p_delivery_confirmed,'company')
$$;

create function kr_invite_api.operator_typed_invites()
returns table(id uuid,email text,recipient_name text,account_type text,invite_status text,created_at timestamptz,expires_at timestamptz,redeemed_at timestamptz)
language plpgsql security definer set search_path='' as $$
begin
 perform kr_invite_api.operator_guard();
 return query select i.id,i.email,i.company_name,i.account_type,
 case when i.redeemed_at is not null then 'accepted' when i.revoked_at is not null then 'revoked'
 when i.expires_at<=now() then 'expired' when i.reserved_until>now() then 'in_progress' else 'pending' end::text,
 i.created_at,i.expires_at,i.redeemed_at
 from kr_private.company_invites i order by i.created_at desc,i.id limit 100;
end $$;

create or replace function kr_invite_api.operator_invites()
returns table(id uuid,email text,company_name text,invite_status text,created_at timestamptz,expires_at timestamptz,redeemed_at timestamptz)
language plpgsql security definer set search_path='' as $$
begin
 perform kr_invite_api.operator_guard();
 return query select i.id,i.email,i.company_name,
 case when i.redeemed_at is not null then 'accepted' when i.revoked_at is not null then 'revoked'
 when i.expires_at<=now() then 'expired' when i.reserved_until>now() then 'in_progress' else 'pending' end::text,
 i.created_at,i.expires_at,i.redeemed_at
 from kr_private.company_invites i where i.account_type='company' order by i.created_at desc,i.id limit 100;
end $$;

create or replace function kr_invite_api.fulfill(p_id uuid,p_user uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare i kr_private.company_invites%rowtype;v_email text;
begin
 select * into i from kr_private.company_invites x where x.id=p_id for update;
 if not found or p_user is null or i.revoked_at is not null then return false;end if;
 select lower(u.email) into v_email from auth.users u where u.id=p_user and u.email_confirmed_at is not null;
 if not found or v_email is distinct from i.email
 or exists(select 1 from kr_private.pilot_operators o where o.user_id=p_user) then return false;end if;
 if i.redeemed_at is not null then return i.redeemed_user_id=p_user and exists(select 1 from public.kr_profiles p where p.user_id=p_user and p.account_type=i.account_type);end if;
 if i.expires_at<=now() or exists(select 1 from public.kr_profiles p where p.user_id=p_user) then return false;end if;
 insert into public.kr_profiles(user_id,account_type,display_name) values(p_user,i.account_type,i.company_name);
 update kr_private.company_invites x set redeemed_at=now(),redeemed_user_id=p_user,claim_id=null,reserved_until=null where x.id=i.id;
 return true;
end $$;

create or replace function kr_invite_api.finish_invite(p_id uuid,p_claim uuid,p_user uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare i kr_private.company_invites%rowtype;
begin
 if p_id is null or p_claim is null or p_user is null then return false;end if;
 select * into i from kr_private.company_invites x where x.id=p_id for update;
 if not found then return false;end if;
 if not exists(select 1 from auth.users u where u.id=p_user and lower(u.email)=i.email and u.email_confirmed_at is not null
  and u.raw_app_meta_data->>'kr_pilot_invite_claim'=p_claim::text) then return false;end if;
 if i.redeemed_at is not null then return kr_invite_api.fulfill(i.id,p_user);end if;
 if i.claim_id is distinct from p_claim or i.reserved_until<=now() or i.revoked_at is not null or i.expires_at<=now() then return false;end if;
 return kr_invite_api.fulfill(i.id,p_user);
end $$;

create function kr_invite_api.redeem_typed_invite(p_code_hash text,p_expected_type text)
returns boolean language plpgsql security definer set search_path='' as $$
declare i kr_private.company_invites%rowtype;v_email text;v_user uuid:=auth.uid();
begin
 if v_user is null or p_code_hash is null or p_code_hash!~'^[0-9a-f]{64}$'
 or exists(select 1 from kr_private.pilot_operators o where o.user_id=v_user) then return false;end if;
 select lower(u.email) into v_email from auth.users u where u.id=v_user and u.email_confirmed_at is not null;
 if not found or v_email is null then return false;end if;
 select * into i from kr_private.company_invites x where x.email=v_email and x.code_hash=p_code_hash for update;
 if not found or p_expected_type is not null and i.account_type<>p_expected_type then return false;end if;
 return kr_invite_api.fulfill(i.id,v_user);
end $$;

create or replace function kr_invite_api.redeem_invite(p_code_hash text)
returns boolean language sql security definer set search_path='' as $$
 select kr_invite_api.redeem_typed_invite(p_code_hash,'company')
$$;

-- An invited existing account must use its invitation, not the legacy
-- private-profile form. Independently issued internal test accounts retain
-- their previous route; the Auth public signup setting is not changed.
create or replace function kr_invite_api.can_create_private_profile() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u where u.id=auth.uid()
  and (u.raw_app_meta_data->>'kr_pilot_invite_claim') is null
  and not exists(select 1 from kr_private.pilot_operators o where o.user_id=u.id)
  and not exists(select 1 from kr_private.company_invites i
   where i.email=lower(u.email) and i.revoked_at is null and i.redeemed_at is null and i.expires_at>now()));
$$;

revoke all on function kr_invite_api.create_typed_invite(uuid,text,text,text,boolean,text),
 kr_invite_api.operator_typed_invites(),kr_invite_api.redeem_typed_invite(text,text)
 from public,anon,authenticated,service_role;
grant execute on function kr_invite_api.create_typed_invite(uuid,text,text,text,boolean,text),
 kr_invite_api.operator_typed_invites(),kr_invite_api.redeem_typed_invite(text,text) to authenticated;

create function public.kr_operator_create_invite_v2(p_id uuid,p_email text,p_recipient_name text,p_code_hash text,p_delivery_confirmed boolean,p_account_type text)
returns uuid language sql security invoker set search_path='' as $$
 select kr_invite_api.create_typed_invite(p_id,p_email,p_recipient_name,p_code_hash,p_delivery_confirmed,p_account_type)
$$;
create function public.kr_operator_invites_v2()
returns table(id uuid,email text,recipient_name text,account_type text,invite_status text,created_at timestamptz,expires_at timestamptz,redeemed_at timestamptz)
language sql security invoker set search_path='' as $$select * from kr_invite_api.operator_typed_invites()$$;
create function public.kr_legacy_private_profile_allowed_v1()
returns boolean language sql stable security invoker set search_path='' as $$select kr_invite_api.can_create_private_profile()$$;
create function public.kr_pilot_redeem_invite_v1(p_code_hash text)
returns boolean language sql security invoker set search_path='' as $$select kr_invite_api.redeem_typed_invite(p_code_hash,null)$$;
revoke all on function public.kr_operator_create_invite_v2(uuid,text,text,text,boolean,text),
 public.kr_operator_invites_v2(),public.kr_pilot_redeem_invite_v1(text),public.kr_legacy_private_profile_allowed_v1() from public,anon,authenticated,service_role;
grant execute on function public.kr_operator_create_invite_v2(uuid,text,text,text,boolean,text),
 public.kr_operator_invites_v2(),public.kr_pilot_redeem_invite_v1(text),public.kr_legacy_private_profile_allowed_v1() to authenticated;
commit;
