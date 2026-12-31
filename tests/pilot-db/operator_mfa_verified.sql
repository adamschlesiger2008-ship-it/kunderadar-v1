-- Only disposable CI Auth fixture. Never run this script in Supabase.
begin;
insert into auth.users(id) values ('c1d00000-0000-4000-8000-000000000001');
insert into kr_private.pilot_operators(user_id) values ('c1d00000-0000-4000-8000-000000000001');
insert into auth.mfa_factors(id,user_id,factor_type,status) values('c1d10000-0000-4000-8000-000000000001','c1d00000-0000-4000-8000-000000000001','totp','verified');
set local role authenticated;
select set_config('request.jwt.claim.sub','c1d00000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
do $$begin
 if not exists(select 1 from public.kr_operator_security_v1() where enabled and verified_totp and not mfa_required and not access_allowed) then raise exception 'verified-factor opt in did not restrict AAL1'; end if;
 begin perform * from public.kr_operator_activity_v1(); raise exception 'AAL1 reads activity'; exception when insufficient_privilege then null; end;
 begin perform public.kr_operator_require_mfa_v1(); raise exception 'AAL1 could require MFA'; exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claims','{"aal":"aal2"}',true);
do $$begin
 if not public.kr_is_operator_v1() then raise exception 'verified AAL2 admin denied'; end if;
 if not public.kr_operator_require_mfa_v1() then raise exception 'MFA latch failed'; end if;
 if not exists(select 1 from public.kr_operator_security_v1() where mfa_required and aal2 and access_allowed) then raise exception 'latch not preserved'; end if;
 perform * from public.kr_billing_history_v1('live');
 if not exists(select 1 from public.kr_operator_activity_v1() where private_customers=0 and visible_companies=0 and visible_quotes=0) then raise exception 'AAL2 activity access'; end if;
end$$;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
do $$begin
 if public.kr_is_operator_v1() then raise exception 'latched AAL1 allowed'; end if;
 begin perform * from public.kr_operator_activity_v1(); raise exception 'latched AAL1 activity'; exception when insufficient_privilege then null; end;
end$$;
reset role;
delete from auth.mfa_factors where id='c1d10000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal2"}',true);
do $$begin
 if public.kr_is_operator_v1() then raise exception 'factor loss bypassed latch'; end if;
end$$;
reset role;
select 'PASS: verified TOTP AAL1 denied, AAL2 allowed, latch and factor-loss lock' as result;
rollback;
