-- Only isolated pilot/CI, all synthetic and rolled back. No Auth API or mail.
begin;
insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values
 ('c2500000-0000-4000-8000-000000000001','typed-operator@example.invalid',now(),'{}'),
 ('c2500000-0000-4000-8000-000000000002','typed-existing@example.invalid',now(),'{"kr_internal_private_test":true}'),
 ('c2500000-0000-4000-8000-000000000003','typed-other@example.invalid',now(),'{}'),
 ('c2500000-0000-4000-8000-000000000004','typed-unconfirmed@example.invalid',null,'{}'),
 ('c2500000-0000-4000-8000-000000000005','typed-manual@example.invalid',now(),'{"kr_internal_private_test":true}'),
 ('c2500000-0000-4000-8000-000000000006','typed-old-company@example.invalid',now(),'{}');
insert into kr_private.pilot_operators(user_id) values('c2500000-0000-4000-8000-000000000001');
set local role anon;
do $$begin
 begin perform * from public.kr_operator_invites_v2();raise exception 'anonymous typed list';exception when insufficient_privilege then null;end;
 begin perform public.kr_pilot_redeem_invite_v1(repeat('a',64));raise exception 'anonymous typed redeem';exception when insufficient_privilege then null;end;
 begin perform public.kr_legacy_private_profile_allowed_v1();raise exception 'anonymous legacy check';exception when insufficient_privilege then null;end;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c2500000-0000-4000-8000-000000000003',true);
do $$begin
 begin perform public.kr_operator_create_invite_v2(gen_random_uuid(),'typed-new@example.invalid','Fiktiv',repeat('a',64),true,'person');raise exception 'ordinary typed issue';exception when insufficient_privilege then null;end;
 begin perform * from public.kr_operator_invites_v2();raise exception 'ordinary typed list';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c2500000-0000-4000-8000-000000000001',true);
do $$begin
 if public.kr_legacy_private_profile_allowed_v1() then raise exception 'operator legacy profile';end if;
 begin perform public.kr_operator_create_invite_v2(gen_random_uuid(),'typed-new@example.invalid','Fiktiv',repeat('a',64),true,'admin');raise exception 'admin invite type';exception when invalid_parameter_value then null;end;
 begin perform public.kr_operator_create_invite_v2(gen_random_uuid(),'typed-new@example.invalid','Fiktiv',repeat('a',64),false,'person');raise exception 'missing consent';exception when invalid_parameter_value then null;end;
 perform public.kr_operator_create_invite_v2('c2510000-0000-4000-8000-000000000001','typed-new@example.invalid','Fiktiv ny kunde',repeat('a',64),true,'person');
 perform public.kr_operator_create_invite_v2('c2510000-0000-4000-8000-000000000001','typed-new@example.invalid','Fiktiv ny kunde',repeat('a',64),true,'person');
 begin perform public.kr_operator_create_invite_v2('c2510000-0000-4000-8000-000000000001','typed-new@example.invalid','Fiktiv ny kunde',repeat('a',64),true,'company');raise exception 'same ID role mutation';exception when invalid_parameter_value then null;end;
 begin perform public.kr_operator_create_invite_v1(gen_random_uuid(),'typed-new@example.invalid','Fiktiv firma',repeat('b',64),true);raise exception 'cross-type duplicate email';exception when invalid_parameter_value then null;end;
 perform public.kr_operator_create_invite_v2('c2510000-0000-4000-8000-000000000002','typed-existing@example.invalid','Fiktiv eksisterende kunde',repeat('b',64),true,'person');
 perform public.kr_operator_create_invite_v2('c2510000-0000-4000-8000-000000000003','typed-revoked@example.invalid','Fiktiv tilbagekaldt',repeat('c',64),true,'person');
 perform public.kr_operator_create_invite_v2('c2510000-0000-4000-8000-000000000004','typed-expired@example.invalid','Fiktiv udløbet',repeat('d',64),true,'person');
 perform public.kr_operator_create_invite_v2('c2510000-0000-4000-8000-000000000005','typed-unconfirmed@example.invalid','Fiktiv ubekræftet',repeat('e',64),true,'person');
 perform public.kr_operator_create_invite_v1('c2510000-0000-4000-8000-000000000006','typed-old-company@example.invalid','Fiktiv firma',repeat('f',64),true);
 if not public.kr_operator_revoke_invite_v1('c2510000-0000-4000-8000-000000000003') then raise exception 'private invitation revoke';end if;
 if (select count(*) from public.kr_operator_invites_v2() where account_type='person')<>5 or (select count(*) from public.kr_operator_invites_v1() where id::text like 'c2510000-%')<>1 then raise exception 'typed list or legacy compatibility';end if;
end$$;
reset role;
update kr_private.company_invites set expires_at=now()-interval '1 second' where id='c2510000-0000-4000-8000-000000000004';
set local role service_role;
do $$declare r record;begin
 if exists(select 1 from public.kr_invite_reserve_service_v1('typed-revoked@example.invalid',repeat('c',64))) then raise exception 'revoked private invite accepted';end if;
 if exists(select 1 from public.kr_invite_reserve_service_v1('typed-expired@example.invalid',repeat('d',64))) then raise exception 'expired private invite accepted';end if;
 select * into r from public.kr_invite_reserve_service_v1('typed-new@example.invalid',repeat('a',64));
 if r.result is distinct from 'reserved' or r.invite_id is null or r.claim_id is null then raise exception 'new private reservation';end if;
 if public.kr_invite_finish_service_v1(r.invite_id,r.claim_id,'c2500000-0000-4000-8000-000000000003') then raise exception 'wrong Auth user';end if;
end$$;
reset role;
insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data)
select 'c2500000-0000-4000-8000-000000000007',email,now(),jsonb_build_object('kr_pilot_invite_claim',claim_id)
from kr_private.company_invites where id='c2510000-0000-4000-8000-000000000001';
select set_config('kr.typed.claim',(select claim_id::text from kr_private.company_invites where id='c2510000-0000-4000-8000-000000000001'),true);
set local role service_role;
do $$begin
 if not public.kr_invite_finish_service_v1('c2510000-0000-4000-8000-000000000001',current_setting('kr.typed.claim')::uuid,'c2500000-0000-4000-8000-000000000007') then raise exception 'private account finalize';end if;
 if not public.kr_invite_finish_service_v1('c2510000-0000-4000-8000-000000000001',current_setting('kr.typed.claim')::uuid,'c2500000-0000-4000-8000-000000000007') then raise exception 'idempotent finish';end if;
 if public.kr_invite_finish_service_v1('c2510000-0000-4000-8000-000000000001',gen_random_uuid(),'c2500000-0000-4000-8000-000000000007') then raise exception 'untrusted replay';end if;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c2500000-0000-4000-8000-000000000007',true);
do $$begin
 if not exists(select 1 from public.kr_profiles where user_id=auth.uid() and account_type='person' and display_name='Fiktiv ny kunde') then raise exception 'private profile role';end if;
 if public.kr_is_operator_v1() or public.kr_pilot_account_route_v1()<>'account' or public.kr_company_redeem_invite_v1(repeat('a',64)) then raise exception 'role escalation or old company RPC';end if;
 if not public.kr_pilot_redeem_invite_v1(repeat('a',64)) then raise exception 'same user replay';end if;
 begin update public.kr_profiles set account_type='company' where user_id=auth.uid();raise exception 'private role mutation';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c2500000-0000-4000-8000-000000000002',true);
do $$begin
 if public.kr_legacy_private_profile_allowed_v1() then raise exception 'invited account bypasses redeem form';end if;
 begin insert into public.kr_profiles(user_id,account_type,display_name) values(auth.uid(),'person','Fiktiv bypass');raise exception 'invite bypass';exception when insufficient_privilege then null;end;
 if public.kr_company_redeem_invite_v1(repeat('b',64)) then raise exception 'old company RPC accepted private invite';end if;
 if not public.kr_pilot_redeem_invite_v1(repeat('b',64)) then raise exception 'private recovery';end if;
 if not exists(select 1 from public.kr_profiles where user_id=auth.uid() and account_type='person') then raise exception 'existing private role';end if;
end$$;
select set_config('request.jwt.claim.sub','c2500000-0000-4000-8000-000000000003',true);
do $$begin
 if public.kr_pilot_redeem_invite_v1(repeat('b',64)) then raise exception 'wrong email redemption';end if;
 -- Model a confirmed but uninvited Auth account, even if a forged JWT
 -- claims it is an internal account. The DB checks actual trusted metadata.
 perform set_config('request.jwt.claims','{"app_metadata":{"kr_internal_private_test":true},"user_metadata":{"kr_internal_private_test":true}}',true);
 if public.kr_legacy_private_profile_allowed_v1() then raise exception 'uninvited signup can create profile';end if;
 begin insert into public.kr_profiles(user_id,account_type,display_name) values(auth.uid(),'person','Ikke inviteret');raise exception 'uninvited profile creation';exception when insufficient_privilege then null;end;
 begin perform public.kr_publish_job_v1(gen_random_uuid(),'Fiktiv opgave','Fiktiv beskrivelse af opgaven','7500','Tømrer','Test','11111111',null,true);raise exception 'uninvited job creation';exception when insufficient_privilege then null;end;
 if exists(select 1 from public.kr_relevant_jobs_v1()) or exists(select 1 from public.kr_message_inbox_v1()) then raise exception 'uninvited account private data';end if;
 perform set_config('request.jwt.claims','{}',true);
end$$;
select set_config('request.jwt.claim.sub','c2500000-0000-4000-8000-000000000004',true);
do $$begin
 if public.kr_pilot_redeem_invite_v1(repeat('e',64)) then raise exception 'unconfirmed private redemption';end if;
end$$;
select set_config('request.jwt.claim.sub','c2500000-0000-4000-8000-000000000005',true);
do $$begin
 if not public.kr_legacy_private_profile_allowed_v1() then raise exception 'legacy manual test account denied';end if;
 insert into public.kr_profiles(user_id,account_type,display_name) values(auth.uid(),'person','Fiktiv internt oprettet');
end$$;
select set_config('request.jwt.claim.sub','c2500000-0000-4000-8000-000000000006',true);
do $$begin
 if not public.kr_pilot_redeem_invite_v1(repeat('f',64)) then raise exception 'legacy company redeem via new RPC';end if;
 if not exists(select 1 from public.kr_profiles where user_id=auth.uid() and account_type='company') then raise exception 'legacy company profile missing';end if;
end$$;
select set_config('request.jwt.claim.sub','c2500000-0000-4000-8000-000000000001',true);
do $$begin
 begin perform public.kr_operator_create_invite_v2(gen_random_uuid(),'typed-manual@example.invalid','Fiktiv',repeat('0',64),true,'company');raise exception 'existing profile re-invited';exception when invalid_parameter_value then null;end;
 if (select count(*) from public.kr_operator_invites_v2() where account_type='person' and invite_status='accepted')<>2 then raise exception 'private accept status';end if;
end$$;
reset role;
update kr_private.pilot_operators set mfa_required=true where user_id='c2500000-0000-4000-8000-000000000001';
set local role authenticated;
do $$begin
 begin perform * from public.kr_operator_invites_v2();raise exception 'MFA typed list bypass';exception when insufficient_privilege then null;end;
 begin perform public.kr_operator_create_invite_v2(gen_random_uuid(),'typed-mfa@example.invalid','Fiktiv',repeat('9',64),true,'person');raise exception 'MFA issue bypass';exception when insufficient_privilege then null;end;
end$$;
reset role;
select 'PASS: typed private/company invitations, new and existing user, exact email, wrong role, uninvited profile/job denied, trusted internal approval, expiry/revocation and MFA' as result;
rollback;
