-- All synthetic Auth rows and invitations are inside rollback; no email,
-- Auth admin API or live account credentials are used.
begin;
insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values
 ('c1f00000-0000-4000-8000-000000000001','kr-fixture-operator@example.invalid',now(),'{}'),
 ('c1f00000-0000-4000-8000-000000000002','kr-fixture-existing@example.invalid',now(),'{}'),
 ('c1f00000-0000-4000-8000-000000000003','kr-fixture-wrong@example.invalid',now(),'{}'),
 ('c1f00000-0000-4000-8000-000000000004','kr-fixture-unconfirmed@example.invalid',null,'{}'),
 ('c1f00000-0000-4000-8000-000000000005','kr-fixture-private@example.invalid',now(),'{}');
insert into kr_private.pilot_operators(user_id) values('c1f00000-0000-4000-8000-000000000001');
set local role anon;
do $$begin
 begin perform * from public.kr_operator_invites_v1();raise exception 'anonymous invite list';exception when insufficient_privilege then null;end;
 begin perform * from public.kr_invite_reserve_service_v1('kr-fixture-new@example.invalid',repeat('1',64));raise exception 'anonymous reserve';exception when insufficient_privilege then null;end;
 begin perform public.kr_company_redeem_invite_v1(repeat('1',64));raise exception 'anonymous redeem';exception when insufficient_privilege then null;end;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c1f00000-0000-4000-8000-000000000003',true);
do $$begin
 begin perform * from public.kr_operator_invites_v1();raise exception 'ordinary invite list';exception when insufficient_privilege then null;end;
 begin perform public.kr_operator_create_invite_v1(gen_random_uuid(),'kr-fixture-new@example.invalid','Fiktiv',repeat('1',64),true);raise exception 'ordinary create';exception when insufficient_privilege then null;end;
 begin perform * from public.kr_invite_reserve_service_v1('kr-fixture-new@example.invalid',repeat('1',64));raise exception 'ordinary reserve';exception when insufficient_privilege then null;end;
 begin perform public.kr_invite_finish_service_v1(gen_random_uuid(),gen_random_uuid(),auth.uid());raise exception 'ordinary finalize';exception when insufficient_privilege then null;end;
 begin insert into public.kr_profiles(user_id,account_type,display_name) values(auth.uid(),'company','Ikke inviteret');raise exception 'company self-role';exception when insufficient_privilege then null;end;
 begin perform * from kr_private.company_invites;raise exception 'raw invites';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c1f00000-0000-4000-8000-000000000001',true);
do $$begin
 begin perform public.kr_operator_create_invite_v1(gen_random_uuid(),'kr-fixture-new@example.invalid','Fiktiv',repeat('1',64),false);raise exception 'missing delivery confirmation';exception when invalid_parameter_value then null;end;
 if public.kr_operator_create_invite_v1('c1f10000-0000-4000-8000-000000000001','KR-FIXTURE-NEW@example.invalid','Fiktiv ny',repeat('1',64),true)<>'c1f10000-0000-4000-8000-000000000001' then raise exception 'invite creation';end if;
 perform public.kr_operator_create_invite_v1('c1f10000-0000-4000-8000-000000000001','kr-fixture-new@example.invalid','Fiktiv ny',repeat('1',64),true);
 begin perform public.kr_operator_create_invite_v1(gen_random_uuid(),'kr-fixture-new@example.invalid','Fiktiv dublet',repeat('2',64),true);raise exception 'duplicate email';exception when invalid_parameter_value then null;end;
 begin perform public.kr_operator_create_invite_v1(gen_random_uuid(),'kr-fixture-operator@example.invalid','Fiktiv admin',repeat('2',64),true);raise exception 'operator invited';exception when invalid_parameter_value then null;end;
 perform public.kr_operator_create_invite_v1('c1f10000-0000-4000-8000-000000000002','kr-fixture-existing@example.invalid','Fiktiv eksisterende',repeat('2',64),true);
 perform public.kr_operator_create_invite_v1('c1f10000-0000-4000-8000-000000000003','kr-fixture-revoked@example.invalid','Fiktiv spærret',repeat('3',64),true);
 perform public.kr_operator_create_invite_v1('c1f10000-0000-4000-8000-000000000004','kr-fixture-expired@example.invalid','Fiktiv udløbet',repeat('4',64),true);
 perform public.kr_operator_create_invite_v1('c1f10000-0000-4000-8000-000000000005','kr-fixture-unconfirmed@example.invalid','Fiktiv ubekræftet',repeat('5',64),true);
 perform public.kr_operator_create_invite_v1('c1f10000-0000-4000-8000-000000000006','kr-fixture-private@example.invalid','Fiktiv privat',repeat('6',64),true);
 if not public.kr_operator_revoke_invite_v1('c1f10000-0000-4000-8000-000000000003') then raise exception 'revoke failed';end if;
 if not exists(select 1 from public.kr_operator_invites_v1() where id='c1f10000-0000-4000-8000-000000000001' and invite_status='pending' and expires_at>now()) then raise exception 'operator lists invitation';end if;
end$$;
reset role;
update kr_private.company_invites set expires_at=now()-interval '1 second' where id='c1f10000-0000-4000-8000-000000000004';
set local role service_role;
do $$declare a record;begin
 if exists(select 1 from public.kr_invite_reserve_service_v1('wrong@example.invalid',repeat('1',64))) then raise exception 'wrong email reserve';end if;
 if exists(select 1 from public.kr_invite_reserve_service_v1('kr-fixture-new@example.invalid',repeat('f',64))) then raise exception 'wrong code reserve';end if;
 if exists(select 1 from public.kr_invite_reserve_service_v1('kr-fixture-revoked@example.invalid',repeat('3',64))) then raise exception 'revoked reserve';end if;
 if exists(select 1 from public.kr_invite_reserve_service_v1('kr-fixture-expired@example.invalid',repeat('4',64))) then raise exception 'expired reserve';end if;
 if (select result from public.kr_invite_reserve_service_v1('kr-fixture-existing@example.invalid',repeat('2',64))) is distinct from 'existing' then raise exception 'existing login pathway';end if;
 select * into a from public.kr_invite_reserve_service_v1('kr-fixture-new@example.invalid',repeat('1',64));
 if a.result is distinct from 'reserved' or a.claim_id is null or a.invite_id is null then raise exception 'reservation failed';end if;
 if (select result from public.kr_invite_reserve_service_v1('kr-fixture-new@example.invalid',repeat('1',64))) is distinct from 'busy' then raise exception 'reservation replay';end if;
 if public.kr_invite_finish_service_v1(a.invite_id,a.claim_id,'c1f00000-0000-4000-8000-000000000003') then raise exception 'wrong user finalized';end if;
end$$;
reset role;
-- Simulate the exact trusted Auth admin API insert, without real API/password.
insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data)
select 'c1f00000-0000-4000-8000-000000000006',email,now(),jsonb_build_object('kr_pilot_invite_claim',claim_id)
from kr_private.company_invites where id='c1f10000-0000-4000-8000-000000000001';
-- Service role does not get the table directly; this setting holds a synthetic claim
-- for the test transaction only.
select set_config('kr.fixture.invite_claim',(select claim_id::text from kr_private.company_invites where id='c1f10000-0000-4000-8000-000000000001'),true);
set local role service_role;
do $$begin
 if public.kr_invite_finish_service_v1('c1f10000-0000-4000-8000-000000000001',gen_random_uuid(),'c1f00000-0000-4000-8000-000000000006') then raise exception 'wrong claim finalized';end if;
 if not public.kr_invite_finish_service_v1('c1f10000-0000-4000-8000-000000000001',current_setting('kr.fixture.invite_claim')::uuid,'c1f00000-0000-4000-8000-000000000006') then raise exception 'finish failed';end if;
 if exists(select 1 from public.kr_invite_reserve_service_v1('kr-fixture-new@example.invalid',repeat('1',64))) then raise exception 'consumed code reused';end if;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c1f00000-0000-4000-8000-000000000006',true);
do $$begin
 if not exists(select 1 from public.kr_profiles where user_id=auth.uid() and account_type='company' and display_name='Fiktiv ny') then raise exception 'company profile missing';end if;
 if public.kr_pilot_account_route_v1()<>'account' or public.kr_is_operator_v1() then raise exception 'membership escalation';end if;
 if not public.kr_company_redeem_invite_v1(repeat('1',64)) then raise exception 'same user idempotent redemption';end if;
end$$;
select set_config('request.jwt.claim.sub','c1f00000-0000-4000-8000-000000000003',true);
do $$begin
 if public.kr_company_redeem_invite_v1(repeat('2',64)) then raise exception 'wrong email redeemed';end if;
 if public.kr_company_redeem_invite_v1(repeat('1',64)) then raise exception 'other user replay';end if;
end$$;
select set_config('request.jwt.claim.sub','c1f00000-0000-4000-8000-000000000004',true);
do $$begin
 if public.kr_company_redeem_invite_v1(repeat('5',64)) then raise exception 'unconfirmed email redeemed';end if;
end$$;
select set_config('request.jwt.claim.sub','c1f00000-0000-4000-8000-000000000005',true);
do $$begin
 if public.kr_legacy_private_profile_allowed_v1() then raise exception 'existing company invite can create private profile';end if;
 begin insert into public.kr_profiles(user_id,account_type,display_name) values(auth.uid(),'person','Fiktiv privat');raise exception 'pending company invite bypass';exception when insufficient_privilege then null;end;
end$$;
-- Simulate an existing profile created before enforcement or by an operator:
-- the invitation must never switch it to the company role.
reset role;
insert into public.kr_profiles(user_id,account_type,display_name) values('c1f00000-0000-4000-8000-000000000005','person','Fiktiv privat');
set local role authenticated;
do $$begin
 if public.kr_company_redeem_invite_v1(repeat('6',64)) then raise exception 'existing private profile changed role';end if;
end$$;
select set_config('request.jwt.claim.sub','c1f00000-0000-4000-8000-000000000002',true);
do $$begin
 if not public.kr_company_redeem_invite_v1(repeat('2',64)) then raise exception 'existing account redeem failed';end if;
 if not exists(select 1 from public.kr_profiles where user_id=auth.uid() and account_type='company') then raise exception 'existing company profile missing';end if;
end$$;
select set_config('request.jwt.claim.sub','c1f00000-0000-4000-8000-000000000001',true);
do $$begin
 if public.kr_operator_revoke_invite_v1('c1f10000-0000-4000-8000-000000000001') then raise exception 'accepted invitation revoked';end if;
 if (select count(*) from public.kr_operator_invites_v1() where id in ('c1f10000-0000-4000-8000-000000000001','c1f10000-0000-4000-8000-000000000002') and invite_status='accepted')<>2 then raise exception 'acceptance counts';end if;
end$$;
reset role;
update kr_private.pilot_operators set mfa_required=true where user_id='c1f00000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','c1f00000-0000-4000-8000-000000000001',true);
do $$begin
 begin perform * from public.kr_operator_invites_v1();raise exception 'MFA bypass list';exception when insufficient_privilege then null;end;
 begin perform public.kr_operator_create_invite_v1(gen_random_uuid(),'test@example.invalid','Fiktiv',repeat('9',64),true);raise exception 'MFA bypass create';exception when insufficient_privilege then null;end;
 begin perform public.kr_operator_revoke_invite_v1('c1f10000-0000-4000-8000-000000000005');raise exception 'MFA bypass revoke';exception when insufficient_privilege then null;end;
end$$;
reset role;
select 'PASS: invite-only company roles, operator/MFA, one-time email-bound code, reserve/finalize, existing account, revoke/expiry and no payment' as result;
rollback;
