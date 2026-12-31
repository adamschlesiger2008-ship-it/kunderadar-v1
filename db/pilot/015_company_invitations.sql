-- Closed company pilot onboarding. Invitation code is generated locally by
-- the operator, stored only as SHA-256, emailed manually to the exact address.
-- No email delivery, public signup, payment or administrator-role grants.
begin;
create schema kr_invite_api;
revoke all on schema kr_invite_api from public,anon,authenticated,service_role;
grant usage on schema kr_invite_api to authenticated,service_role;
create table kr_private.company_invites (
 id uuid primary key,
 email text not null check(email=lower(btrim(email)) and char_length(email)<=254 and email~'^[^[:space:]@<>]+@[^[:space:]@<>]+[.][^[:space:]@<>]+$'),
 company_name text not null check(company_name=btrim(company_name) and char_length(company_name) between 2 and 160),
 code_hash text not null unique check(code_hash~'^[0-9a-f]{64}$'),
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default (now()+interval '7 days'),
 revoked_at timestamptz,
 claim_id uuid,
 reserved_until timestamptz,
 redeemed_at timestamptz,
 redeemed_user_id uuid references auth.users(id) on delete set null,
 check((claim_id is null)=(reserved_until is null)),
 check(redeemed_at is not null or redeemed_user_id is null),
 check(not (revoked_at is not null and redeemed_at is not null))
);
alter table kr_private.company_invites enable row level security;
revoke all on kr_private.company_invites from public,anon,authenticated,service_role;
create index company_invites_email_idx on kr_private.company_invites(email);
create index company_invites_creator_idx on kr_private.company_invites(created_by);
create index company_invites_redeemed_user_idx on kr_private.company_invites(redeemed_user_id);
create index company_invites_created_idx on kr_private.company_invites(created_at desc,id);
-- Operator functions inherit the same optional/required AAL2 rule as finance.
create function kr_invite_api.operator_guard() returns void
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from kr_private.pilot_operators o where o.user_id=auth.uid() and o.enabled for share;
 if not found or not kr_operator_api.is_operator() then
  raise exception using errcode='42501',message='Operator access required';
 end if;
end $$;
create function kr_invite_api.create_invite(p_id uuid,p_email text,p_company_name text,p_code_hash text,p_delivery_confirmed boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_email text:=lower(btrim(p_email));v_name text:=btrim(p_company_name);v_old kr_private.company_invites%rowtype;
begin
 perform kr_invite_api.operator_guard();
 if p_id is null or p_delivery_confirmed is distinct from true or v_email is null or char_length(v_email)>254
 or v_email!~'^[^[:space:]@<>]+@[^[:space:]@<>]+[.][^[:space:]@<>]+$'
 or v_name is null or char_length(v_name) not between 2 and 160
 or p_code_hash is null or p_code_hash!~'^[0-9a-f]{64}$' then
  raise exception using errcode='22023',message='Invalid invitation';
 end if;
 -- Serialize issuance to keep one open invitation per email and a bounded pilot.
 perform pg_catalog.pg_advisory_xact_lock(140152026);
 select * into v_old from kr_private.company_invites i where i.id=p_id;
 if found then
  if v_old.email=v_email and v_old.company_name=v_name and v_old.code_hash=p_code_hash
   and v_old.revoked_at is null and v_old.redeemed_at is null and v_old.expires_at>now() then return v_old.id;end if;
  raise exception using errcode='22023',message='Invitation request already used';
 end if;
 if exists(select 1 from kr_private.company_invites i where i.email=v_email and i.revoked_at is null and i.redeemed_at is null and i.expires_at>now())
 or exists(select 1 from auth.users u where lower(u.email)=v_email and (
   exists(select 1 from kr_private.pilot_operators o where o.user_id=u.id)
   or exists(select 1 from public.kr_profiles p where p.user_id=u.id))) then
  raise exception using errcode='22023',message='Email unavailable for a new company invitation';
 end if;
 if (select count(*) from kr_private.company_invites i where i.revoked_at is null and i.redeemed_at is null and i.expires_at>now())>=20 then
  raise exception using errcode='22023',message='Pilot invitation limit reached';
 end if;
 insert into kr_private.company_invites(id,email,company_name,code_hash,created_by) values(p_id,v_email,v_name,p_code_hash,auth.uid());
 return p_id;
end $$;
create function kr_invite_api.operator_invites()
returns table(id uuid,email text,company_name text,invite_status text,created_at timestamptz,expires_at timestamptz,redeemed_at timestamptz)
language plpgsql security definer set search_path='' as $$
begin
 perform kr_invite_api.operator_guard();
 return query select i.id,i.email,i.company_name,
 case when i.redeemed_at is not null then 'accepted' when i.revoked_at is not null then 'revoked'
 when i.expires_at<=now() then 'expired' when i.reserved_until>now() then 'in_progress' else 'pending' end::text,
 i.created_at,i.expires_at,i.redeemed_at
 from kr_private.company_invites i order by i.created_at desc,i.id limit 100;
end $$;
create function kr_invite_api.revoke_invite(p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare i kr_private.company_invites%rowtype;
begin
 perform kr_invite_api.operator_guard();
 select * into i from kr_private.company_invites x where x.id=p_id for update;
 if not found or i.redeemed_at is not null then return false;end if;
 if i.revoked_at is not null then return true;end if;
 update kr_private.company_invites x set revoked_at=now(),claim_id=null,reserved_until=null where x.id=i.id;
 return true;
end $$;

-- Internal account enrollment. Caller must hold a valid invite and be
-- the exact confirmed email, not any existing private/company or admin account.
create function kr_invite_api.fulfill(p_id uuid,p_user uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare i kr_private.company_invites%rowtype;v_email text;
begin
 select * into i from kr_private.company_invites x where x.id=p_id for update;
 if not found or p_user is null or i.revoked_at is not null then return false;end if;
 if i.redeemed_at is not null then return i.redeemed_user_id=p_user and exists(select 1 from public.kr_profiles p where p.user_id=p_user and p.account_type='company');end if;
 if i.expires_at<=now() then return false;end if;
 select lower(u.email) into v_email from auth.users u where u.id=p_user and u.email_confirmed_at is not null;
 if not found or v_email is distinct from i.email
 or exists(select 1 from kr_private.pilot_operators o where o.user_id=p_user)
 or exists(select 1 from public.kr_profiles p where p.user_id=p_user) then return false;end if;
 insert into public.kr_profiles(user_id,account_type,display_name) values(p_user,'company',i.company_name);
 update kr_private.company_invites x set redeemed_at=now(),redeemed_user_id=p_user,claim_id=null,reserved_until=null where x.id=i.id;
 return true;
end $$;

-- Edge Function only: reserve a code (never creates an Auth user itself).
-- Returns existing only to a caller already possessing the matching code.
create function kr_invite_api.reserve_invite(p_email text,p_code_hash text)
returns table(result text,invite_id uuid,claim_id uuid)
language plpgsql security definer set search_path='' as $$
declare i kr_private.company_invites%rowtype;v_claim uuid;
begin
 if p_email is null or p_code_hash is null or p_code_hash!~'^[0-9a-f]{64}$' or char_length(p_email)>254 then return;end if;
 select * into i from kr_private.company_invites x where x.email=lower(btrim(p_email)) and x.code_hash=p_code_hash for update;
 if not found or i.revoked_at is not null or i.expires_at<=now() or i.redeemed_at is not null then return;end if;
 if exists(select 1 from auth.users u where lower(u.email)=i.email) then
  if exists(select 1 from auth.users u where lower(u.email)=i.email and (
   exists(select 1 from kr_private.pilot_operators o where o.user_id=u.id)
   or exists(select 1 from public.kr_profiles p where p.user_id=u.id))) then return;end if;
  return query select 'existing'::text,null::uuid,null::uuid;return;
 end if;
 if i.reserved_until>now() then return query select 'busy'::text,null::uuid,null::uuid;return;end if;
 v_claim:=gen_random_uuid();
 update kr_private.company_invites x set claim_id=v_claim,reserved_until=now()+interval '3 minutes' where x.id=i.id;
 return query select 'reserved'::text,i.id,v_claim;
end $$;
-- Auth admin.createUser supplies a trusted app_metadata reservation marker.
-- Only service_role can finalize, with the exact Auth user's confirmed email.
create function kr_invite_api.finish_invite(p_id uuid,p_claim uuid,p_user uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare i kr_private.company_invites%rowtype;
begin
 if p_id is null or p_claim is null or p_user is null then return false;end if;
 select * into i from kr_private.company_invites x where x.id=p_id for update;
 if not found then return false;end if;
 if i.redeemed_at is not null then return i.redeemed_user_id=p_user and exists(select 1 from public.kr_profiles p where p.user_id=p_user and p.account_type='company');end if;
 if i.claim_id is distinct from p_claim or i.reserved_until<=now() or i.revoked_at is not null or i.expires_at<=now() then return false;end if;
 if not exists(select 1 from auth.users u where u.id=p_user and lower(u.email)=i.email and u.email_confirmed_at is not null
  and u.raw_app_meta_data->>'kr_pilot_invite_claim'=p_claim::text) then return false;end if;
 return kr_invite_api.fulfill(i.id,p_user);
end $$;
-- Recovery / existing confirmed account: redeem after signing in. The code
-- is still required, and the Auth email is read on the server, not from claims.
create function kr_invite_api.redeem_invite(p_code_hash text)
returns boolean language plpgsql security definer set search_path='' as $$
declare i kr_private.company_invites%rowtype;v_email text;v_user uuid:=auth.uid();
begin
 if v_user is null or p_code_hash is null or p_code_hash!~'^[0-9a-f]{64}$'
 or exists(select 1 from kr_private.pilot_operators o where o.user_id=v_user) then return false;end if;
 select lower(u.email) into v_email from auth.users u where u.id=v_user and u.email_confirmed_at is not null;
 if not found or v_email is null then return false;end if;
 select * into i from kr_private.company_invites x where x.email=v_email and x.code_hash=p_code_hash for update;
 if not found then return false;end if;
 return kr_invite_api.fulfill(i.id,v_user);
end $$;
-- Existing company profiles remain untouched. New profiles cannot self-assign
-- company role; invited Auth users with unfinished enrollment cannot accidentally
-- become private accounts. Existing independently verified private test users can.
create function kr_invite_api.can_create_private_profile() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u where u.id=auth.uid() and (u.raw_app_meta_data->>'kr_pilot_invite_claim') is null);
$$;
create policy pilot_company_invitation_required on public.kr_profiles
 as restrictive for insert to authenticated
 with check(account_type='person' and (select kr_invite_api.can_create_private_profile()));

-- Narrow public invoker wrappers. Service-only reserve/finalize cannot be
-- invoked via an ordinary user's JWT or browser publishable key.
revoke all on all functions in schema kr_invite_api from public,anon,authenticated,service_role;
grant execute on function kr_invite_api.create_invite(uuid,text,text,text,boolean),
 kr_invite_api.operator_invites(),kr_invite_api.revoke_invite(uuid),kr_invite_api.redeem_invite(text),
 kr_invite_api.can_create_private_profile() to authenticated;
grant execute on function kr_invite_api.reserve_invite(text,text),kr_invite_api.finish_invite(uuid,uuid,uuid) to service_role;
create function public.kr_operator_create_invite_v1(p_id uuid,p_email text,p_company_name text,p_code_hash text,p_delivery_confirmed boolean)
returns uuid language sql security invoker set search_path='' as $$select kr_invite_api.create_invite(p_id,p_email,p_company_name,p_code_hash,p_delivery_confirmed)$$;
create function public.kr_operator_invites_v1()
returns table(id uuid,email text,company_name text,invite_status text,created_at timestamptz,expires_at timestamptz,redeemed_at timestamptz)
language sql security invoker set search_path='' as $$ select * from kr_invite_api.operator_invites() $$;
create function public.kr_operator_revoke_invite_v1(p_id uuid)
returns boolean language sql security invoker set search_path='' as $$select kr_invite_api.revoke_invite(p_id)$$;
create function public.kr_company_redeem_invite_v1(p_code_hash text)
returns boolean language sql security invoker set search_path='' as $$select kr_invite_api.redeem_invite(p_code_hash)$$;
create function public.kr_invite_reserve_service_v1(p_email text,p_code_hash text)
returns table(result text,invite_id uuid,claim_id uuid)
language sql security invoker set search_path='' as $$select * from kr_invite_api.reserve_invite(p_email,p_code_hash)$$;
create function public.kr_invite_finish_service_v1(p_id uuid,p_claim uuid,p_user uuid)
returns boolean language sql security invoker set search_path='' as $$select kr_invite_api.finish_invite(p_id,p_claim,p_user)$$;
revoke all on function public.kr_operator_create_invite_v1(uuid,text,text,text,boolean),
 public.kr_operator_invites_v1(),public.kr_operator_revoke_invite_v1(uuid),public.kr_company_redeem_invite_v1(text),
 public.kr_invite_reserve_service_v1(text,text),public.kr_invite_finish_service_v1(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.kr_operator_create_invite_v1(uuid,text,text,text,boolean),public.kr_operator_invites_v1(),
 public.kr_operator_revoke_invite_v1(uuid),public.kr_company_redeem_invite_v1(text) to authenticated;
grant execute on function public.kr_invite_reserve_service_v1(text,text),public.kr_invite_finish_service_v1(uuid,uuid,uuid) to service_role;
commit;
