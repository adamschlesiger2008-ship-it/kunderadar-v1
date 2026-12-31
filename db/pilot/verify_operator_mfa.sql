-- Safe on isolated pilot and in CI. Synthetic users; no factor secret writes.
begin;
insert into auth.users(id) values ('c1c00000-0000-4000-8000-000000000001'),('c1c00000-0000-4000-8000-000000000002'),('c1c00000-0000-4000-8000-000000000003');
insert into kr_private.pilot_operators(user_id,mfa_required) values ('c1c00000-0000-4000-8000-000000000001',false),('c1c00000-0000-4000-8000-000000000002',true);
set local role anon;
do $$begin
 begin perform * from public.kr_operator_security_v1(); raise exception 'anonymous security status'; exception when insufficient_privilege then null; end;
 begin perform public.kr_operator_require_mfa_v1(); raise exception 'anonymous MFA activation'; exception when insufficient_privilege then null; end;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c1c00000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
do $$begin
 if not exists(select 1 from public.kr_operator_security_v1() where enabled and not mfa_required and not verified_totp and not aal2 and access_allowed) then raise exception 'unconfigured operator locked out'; end if;
 if not public.kr_is_operator_v1() then raise exception 'optional MFA blocks existing administrator'; end if;
 begin perform public.kr_operator_require_mfa_v1(); raise exception 'MFA without proof'; exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','c1c00000-0000-4000-8000-000000000002',true);
do $$begin
 if public.kr_is_operator_v1() or not exists(select 1 from public.kr_operator_security_v1() where enabled and mfa_required and not access_allowed) then raise exception 'MFA latch bypass'; end if;
 if public.kr_pilot_account_route_v1()<>'operator' then raise exception 'MFA account sent to customer'; end if;
 begin perform * from public.kr_operator_queue_v1(); raise exception 'queue available without MFA'; exception when insufficient_privilege then null; end;
 begin perform * from public.kr_operator_counts_v1(); raise exception 'counts available without MFA'; exception when insufficient_privilege then null; end;
 begin perform * from public.kr_billing_history_v1('live'); raise exception 'history available without MFA'; exception when insufficient_privilege then null; end;
 begin perform * from public.kr_billing_summary_v1('test'); raise exception 'summary available without MFA'; exception when insufficient_privilege then null; end;
 begin perform public.kr_operator_decide_v1(null,null,null,null,false); raise exception 'decision allowed without MFA'; exception when insufficient_privilege then null; end;
 begin perform public.kr_billing_test_action_v1(null,null,null,null,null); raise exception 'test write allowed without MFA'; exception when insufficient_privilege then null; end;
end$$;
-- Even an AAL2 JWT can't pass after the verified TOTP factor is lost.
select set_config('request.jwt.claims','{"aal":"aal2"}',true);
do $$begin
 if public.kr_is_operator_v1() then raise exception 'missing factor allowed'; end if;
 begin perform public.kr_operator_require_mfa_v1(); raise exception 'latch enabled without verified factor'; exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','c1c00000-0000-4000-8000-000000000003',true);
do $$begin
 if exists(select 1 from public.kr_operator_security_v1()) or public.kr_is_operator_v1() then raise exception 'ordinary account security access'; end if;
 begin perform public.kr_operator_require_mfa_v1(); raise exception 'ordinary account MFA elevation'; exception when insufficient_privilege then null; end;
end$$;
reset role;
select 'PASS: existing operator optional, missing factor and AAL denied, billing/review writes denied, no ordinary elevation' as result;
rollback;
