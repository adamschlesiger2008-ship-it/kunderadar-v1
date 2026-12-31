-- Reserve administration accounts for the operator portal, including disabled
-- memberships. Only an authenticated caller may ask for their own destination.
begin;
create function kr_operator_api.account_route() returns text
language sql stable security definer set search_path='' as $$
 select case when auth.uid() is null then null
   when exists(select 1 from kr_private.pilot_operators o where o.user_id=auth.uid()) then 'operator'
   else 'account' end;
$$;
revoke all on function kr_operator_api.account_route() from public,anon,authenticated;
grant execute on function kr_operator_api.account_route() to authenticated;
create function public.kr_pilot_account_route_v1() returns text
language sql stable security invoker set search_path='' as $$ select kr_operator_api.account_route() $$;
revoke all on function public.kr_pilot_account_route_v1() from public,anon,authenticated;
grant execute on function public.kr_pilot_account_route_v1() to authenticated;
-- Keep the existing self-ownership check. Restrictive policy also applies if
-- another permissive INSERT policy is added later. Disabled admin accounts stay
-- reserved, not accidentally eligible for self-service customer onboarding.
create policy pilot_operator_profile_separation on public.kr_profiles
 as restrictive for insert to authenticated
 with check ((select kr_operator_api.account_route())='account');
commit;
