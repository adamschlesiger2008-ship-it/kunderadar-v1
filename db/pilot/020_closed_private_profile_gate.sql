-- Defense in depth: Supabase's Auth-level signup toggle is still on (dashboard
-- login is needed to change it). A newly registered or confirmed Auth account
-- must not acquire any KundeRadar private profile without operator invitation.
-- Only explicitly approved, independently created internal accounts may use
-- the legacy form. This flag is trusted Auth app_metadata stored on the server,
-- never client user_metadata or a supplied/stale JWT claim.
begin;
create or replace function kr_invite_api.can_create_private_profile() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u where u.id=auth.uid()
  and u.email_confirmed_at is not null and u.email is not null
  and u.raw_app_meta_data->'kr_internal_private_test'='true'::jsonb
  and (u.raw_app_meta_data->>'kr_pilot_invite_claim') is null
  and not exists(select 1 from kr_private.pilot_operators o where o.user_id=u.id)
  and not exists(select 1 from kr_private.company_invites i
   where i.email=lower(u.email) and i.revoked_at is null and i.redeemed_at is null and i.expires_at>now()));
$$;
-- Existing restrictive INSERT policy and public read-only wrapper invoke
-- this same function. The invitation definer performs a separate, verified,
-- role-specific atomic insert; already-created profiles are unchanged.
commit;
