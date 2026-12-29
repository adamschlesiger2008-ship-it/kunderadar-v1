-- Disposable role tests only, rollback all test users, listings, membership and audit.
begin;
insert into auth.users(id) values
 ('c1800000-0000-4000-8000-000000000001'),
 ('c1800000-0000-4000-8000-000000000002'),
 ('c1800000-0000-4000-8000-000000000003'),
 ('c1800000-0000-4000-8000-000000000004');
insert into public.kr_profiles(user_id,account_type,display_name) values
 ('c1800000-0000-4000-8000-000000000001','company','Fiktiv review 1'),
 ('c1800000-0000-4000-8000-000000000002','company','Fiktiv review 2'),
 ('c1800000-0000-4000-8000-000000000003','company','Fiktiv review 3'),
 ('c1800000-0000-4000-8000-000000000004','person','Fiktiv review 4');
insert into kr_private.pilot_operators(user_id) values('c1800000-0000-4000-8000-000000000001');
insert into public.kr_service_listings(id,user_id,company_name,cvr,industry,work_type,city,region,contact_email,phone,public_contact_consent) values
 ('c1810000-0000-4000-8000-000000000001','c1800000-0000-4000-8000-000000000001','Fiktiv review 1','00001801','Tømrer','Test','Testby','Midtjylland','test@example.invalid','11111111',true),
 ('c1810000-0000-4000-8000-000000000002','c1800000-0000-4000-8000-000000000002','Fiktiv review 2','00001802','Tømrer','Test','Testby','Midtjylland','test@example.invalid','11111111',true),
 ('c1810000-0000-4000-8000-000000000003','c1800000-0000-4000-8000-000000000003','Fiktiv review 3','00001802','Tømrer','Test','Testby','Midtjylland','test@example.invalid','11111111',true);

set local role anon;
do $$begin
 begin perform public.kr_is_operator_v1(); raise exception 'anonymous operator check'; exception when insufficient_privilege then null; end;
 begin perform * from public.kr_operator_queue_v1(); raise exception 'anonymous operator queue'; exception when insufficient_privilege then null; end;
 begin perform * from public.kr_my_listing_review_v1(); raise exception 'anonymous own review'; exception when insufficient_privilege then null; end;
 begin perform review_version from public.kr_service_listings; raise exception 'anonymous review token'; exception when insufficient_privilege then null; end;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c1800000-0000-4000-8000-000000000002',true);
do $$begin
 if public.kr_is_operator_v1() then raise exception 'company self operator'; end if;
 begin perform * from public.kr_operator_queue_v1(); raise exception 'company sees operator queue'; exception when insufficient_privilege then null; end;
 begin perform * from public.kr_operator_counts_v1(); raise exception 'company sees counts'; exception when insufficient_privilege then null; end;
 begin perform public.kr_operator_decide_v1('c1810000-0000-4000-8000-000000000002',(select review_version from public.kr_service_listings where id='c1810000-0000-4000-8000-000000000002'),'approve','verified',true); raise exception 'company self approver'; exception when insufficient_privilege then null; end;
 begin insert into kr_private.pilot_operators(user_id) values(auth.uid()); raise exception 'self grants membership'; exception when insufficient_privilege then null; end;
 begin update public.kr_service_listings set review_version=gen_random_uuid() where id='c1810000-0000-4000-8000-000000000002'; raise exception 'review version writable'; exception when insufficient_privilege then null; end;
 if (select review_status from public.kr_my_listing_review_v1()) is distinct from 'pending' then raise exception 'owner pending status'; end if;
end$$;
select set_config('request.jwt.claim.sub','c1800000-0000-4000-8000-000000000004',true);
do $$begin
 if public.kr_is_operator_v1() or exists(select 1 from public.kr_my_listing_review_v1()) then raise exception 'private account review leak'; end if;
 begin perform * from public.kr_operator_queue_v1(); raise exception 'private user sees queue'; exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','c1800000-0000-4000-8000-000000000001',true);
do $$begin
 if not public.kr_is_operator_v1() then raise exception 'operator missing'; end if;
 if (select total from public.kr_operator_counts_v1() where review_status='pending')<>2 then raise exception 'pending count'; end if;
 if exists(select 1 from public.kr_operator_queue_v1() where id='c1810000-0000-4000-8000-000000000001') then raise exception 'self listing queue'; end if;
 begin perform public.kr_operator_decide_v1('c1810000-0000-4000-8000-000000000001',(select review_version from public.kr_service_listings where id='c1810000-0000-4000-8000-000000000001'),'approve','verified',true); raise exception 'operator self-approval'; exception when insufficient_privilege then null; end;
 begin perform * from kr_private.listing_review_log; raise exception 'raw audit leak'; exception when insufficient_privilege then null; end;
end$$;
select set_config('kr.test.stale_version',(select review_version::text from public.kr_operator_queue_v1() where id='c1810000-0000-4000-8000-000000000002'),true);
select set_config('request.jwt.claim.sub','c1800000-0000-4000-8000-000000000002',true);
update public.kr_service_listings set description='Ændret fiktiv beskrivelse' where id='c1810000-0000-4000-8000-000000000002';
select set_config('request.jwt.claim.sub','c1800000-0000-4000-8000-000000000001',true);
do $$declare v uuid; begin
 begin perform public.kr_operator_decide_v1('c1810000-0000-4000-8000-000000000002',current_setting('kr.test.stale_version')::uuid,'approve','verified',true);
 raise exception 'stale approval succeeded'; exception when serialization_failure then null; end;
 select review_version into v from public.kr_operator_queue_v1() where id='c1810000-0000-4000-8000-000000000002';
 if public.kr_operator_decide_v1('c1810000-0000-4000-8000-000000000002',v,'request_changes','profile_incomplete',false)<>'changes_requested' then raise exception 'request changes failed'; end if;
 begin perform public.kr_operator_decide_v1('c1810000-0000-4000-8000-000000000002',v,'approve','verified',true); raise exception 'unchanged rejected profile approved'; exception when invalid_parameter_value then null; end;
end$$;
select set_config('request.jwt.claim.sub','c1800000-0000-4000-8000-000000000002',true);
do $$begin
 if not exists(select 1 from public.kr_my_listing_review_v1() where review_status='changes_requested' and reason_code='profile_incomplete') then raise exception 'owner status after changes requested'; end if;
 update public.kr_service_listings set description='Ny fiktiv komplet beskrivelse' where id='c1810000-0000-4000-8000-000000000002';
 if (select review_status from public.kr_my_listing_review_v1()) is distinct from 'pending' then raise exception 'edited profile not pending'; end if;
end$$;
select set_config('request.jwt.claim.sub','c1800000-0000-4000-8000-000000000001',true);
do $$declare v uuid; begin
 select review_version into v from public.kr_operator_queue_v1() where id='c1810000-0000-4000-8000-000000000002';
 begin perform public.kr_operator_decide_v1('c1810000-0000-4000-8000-000000000002',v,'approve','verified',false); raise exception 'approval without attestation'; exception when invalid_parameter_value then null; end;
 if public.kr_operator_decide_v1('c1810000-0000-4000-8000-000000000002',v,'approve','verified',true)<>'active' then raise exception 'valid approval failed'; end if;
 if (select review_status from public.kr_operator_queue_v1() where id='c1810000-0000-4000-8000-000000000002')<>'active' then raise exception 'active queue status'; end if;
 if (select total from public.kr_operator_counts_v1() where review_status='active')<>1 then raise exception 'active count'; end if;
 begin perform public.kr_operator_decide_v1('c1810000-0000-4000-8000-000000000002',v,'approve','verified',true); raise exception 'duplicate approval'; exception when invalid_parameter_value then null; end;
 select review_version into v from public.kr_operator_queue_v1() where id='c1810000-0000-4000-8000-000000000003';
 if (select review_status from public.kr_operator_queue_v1() where id='c1810000-0000-4000-8000-000000000003')<>'trial_unavailable' then raise exception 'duplicate CVR eligibility'; end if;
 begin perform public.kr_operator_decide_v1('c1810000-0000-4000-8000-000000000003',v,'approve','verified',true); raise exception 'duplicate CVR approved'; exception when invalid_parameter_value then null; end;
end$$;
reset role;
do $$begin
 if (select subscription_until from public.kr_service_listings where id='c1810000-0000-4000-8000-000000000002') is distinct from (select started_at+interval '336 hours' from kr_private.trial_history where cvr='00001802') then raise exception 'operator altered trial duration'; end if;
 if (select count(*) from kr_private.listing_review_log where listing_id='c1810000-0000-4000-8000-000000000002')<>2 then raise exception 'audit missing or duplicate events'; end if;
end$$;
set local role anon;
do $$begin
 if not exists(select 1 from public.kr_directory_v1 where id='c1810000-0000-4000-8000-000000000002') then raise exception 'approved listing not visible'; end if;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c1800000-0000-4000-8000-000000000001',true);
do $$declare v uuid; begin
 select review_version into v from public.kr_operator_queue_v1() where id='c1810000-0000-4000-8000-000000000002';
 begin perform public.kr_operator_decide_v1('c1810000-0000-4000-8000-000000000002',v,'revoke','verification_invalid',false); raise exception 'revoke without confirmation'; exception when invalid_parameter_value then null; end;
 if public.kr_operator_decide_v1('c1810000-0000-4000-8000-000000000002',v,'revoke','verification_invalid',true)<>'revoked' then raise exception 'revoke failed'; end if;
end$$;
select set_config('request.jwt.claim.sub','c1800000-0000-4000-8000-000000000002',true);
do $$begin
 if not exists(select 1 from public.kr_my_listing_review_v1() where review_status='revoked' and reason_code='verification_invalid') then raise exception 'owner revoke status'; end if;
 if exists(select 1 from public.kr_service_listings where id='c1810000-0000-4000-8000-000000000002' and (approved or subscription_until is not null)) then raise exception 'revoked profile retains access'; end if;
end$$;
reset role;
set local role anon;
do $$begin
 if exists(select 1 from public.kr_directory_v1 where id='c1810000-0000-4000-8000-000000000002') then raise exception 'revoked profile public'; end if;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c1800000-0000-4000-8000-000000000002',true);
update public.kr_service_listings set description='Fornyet fiktiv beskrivelse' where id='c1810000-0000-4000-8000-000000000002';
select set_config('request.jwt.claim.sub','c1800000-0000-4000-8000-000000000001',true);
do $$declare v uuid; begin
 select review_version into v from public.kr_operator_queue_v1() where id='c1810000-0000-4000-8000-000000000002';
 if public.kr_operator_decide_v1('c1810000-0000-4000-8000-000000000002',v,'approve','verified',true)<>'active' then raise exception 'reapproval failed'; end if;
end$$;
reset role;
do $$begin
 if (select subscription_until from public.kr_service_listings where id='c1810000-0000-4000-8000-000000000002') is distinct from (select started_at+interval '336 hours' from kr_private.trial_history where cvr='00001802') then raise exception 'reapproval extended trial'; end if;
 if (select count(*) from kr_private.listing_review_log where listing_id='c1810000-0000-4000-8000-000000000002')<>4 then raise exception 'audit after revoke/reapproval'; end if;
end$$;
-- Contact / location changes hide the previously verified listing.
set local role authenticated;
select set_config('request.jwt.claim.sub','c1800000-0000-4000-8000-000000000002',true);
do $$begin
 update public.kr_service_listings set phone='22222222' where id='c1810000-0000-4000-8000-000000000002';
 if not exists(select 1 from public.kr_service_listings where id='c1810000-0000-4000-8000-000000000002' and not approved and subscription_until is null) then raise exception 'contact edit retains approval'; end if;
 if not exists(select 1 from public.kr_my_listing_review_v1() where review_status='pending') then raise exception 'contact edit not pending'; end if;
end$$;
reset role;
update kr_private.pilot_operators set enabled=false where user_id='c1800000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','c1800000-0000-4000-8000-000000000001',true);
do $$begin
 if public.kr_is_operator_v1() then raise exception 'disabled operator still authorized'; end if;
 begin perform * from public.kr_operator_queue_v1(); raise exception 'disabled operator sees queue'; exception when insufficient_privilege then null; end;
 begin perform public.kr_operator_decide_v1('c1810000-0000-4000-8000-000000000002',gen_random_uuid(),'revoke','other',false); raise exception 'disabled operator performs decision'; exception when insufficient_privilege then null; end;
end$$;
reset role;
rollback;
select 'PASS: operator role, deny self-approval, stale review, changes, verified approval, CVR trial, revoke, audit, contact re-review and role revocation' as result;
