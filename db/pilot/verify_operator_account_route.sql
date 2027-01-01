-- Synthetic identities: whole verification is disposable, no user password or login.
begin;
insert into auth.users(id) values ('c1a00000-0000-4000-8000-000000000001'),('c1a00000-0000-4000-8000-000000000002'),('c1a00000-0000-4000-8000-000000000003');
-- Explicitly approve only this disposable internal private fixture, not real accounts.
update auth.users set email='kr-route-internal@example.invalid',email_confirmed_at=now(),raw_app_meta_data='{"kr_internal_private_test":true}'::jsonb where id='c1a00000-0000-4000-8000-000000000003';
insert into kr_private.pilot_operators(user_id,enabled) values ('c1a00000-0000-4000-8000-000000000001',true),('c1a00000-0000-4000-8000-000000000002',false);
set local role anon;
do $$begin
 begin perform public.kr_pilot_account_route_v1(); raise exception 'anonymous route accessible'; exception when insufficient_privilege then null; end;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c1a00000-0000-4000-8000-000000000001',true);
do $$begin
 if public.kr_pilot_account_route_v1() is distinct from 'operator' or not public.kr_is_operator_v1() then raise exception 'active administrator route mismatch'; end if;
 begin insert into public.kr_profiles(user_id,account_type,display_name) values(auth.uid(),'person','Fiktiv admin'); raise exception 'admin profile allowed'; exception when insufficient_privilege then null; end;
 begin insert into public.kr_profiles(user_id,account_type,display_name) values(auth.uid(),'company','Fiktiv admin'); raise exception 'admin company profile allowed'; exception when insufficient_privilege then null; end;
 perform * from public.kr_billing_summary_v1('live');
end$$;
select set_config('request.jwt.claim.sub','c1a00000-0000-4000-8000-000000000002',true);
do $$begin
 if public.kr_pilot_account_route_v1() is distinct from 'operator' or public.kr_is_operator_v1() then raise exception 'disabled administrator route mismatch'; end if;
 begin insert into public.kr_profiles(user_id,account_type,display_name) values(auth.uid(),'person','Fiktiv admin'); raise exception 'disabled admin profile allowed'; exception when insufficient_privilege then null; end;
 begin perform * from public.kr_billing_summary_v1('live'); raise exception 'disabled administrator billing allowed'; exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','c1a00000-0000-4000-8000-000000000003',true);
do $$begin
 if public.kr_pilot_account_route_v1() is distinct from 'account' or public.kr_is_operator_v1() then raise exception 'ordinary account route mismatch'; end if;
 insert into public.kr_profiles(user_id,account_type,display_name) values(auth.uid(),'person','Fiktiv kunde');
 if not exists(select 1 from public.kr_profiles where user_id=auth.uid()) then raise exception 'ordinary profile unavailable'; end if;
 begin perform * from public.kr_billing_summary_v1('live'); raise exception 'ordinary billing allowed'; exception when insufficient_privilege then null; end;
 begin insert into kr_private.pilot_operators(user_id) values(auth.uid()); raise exception 'ordinary user elevated'; exception when insufficient_privilege then null; end;
end$$;
reset role;
select 'PASS: operator-only route, active and disabled roles, profile prevention, ordinary onboarding, billing denial' as result;
rollback;
