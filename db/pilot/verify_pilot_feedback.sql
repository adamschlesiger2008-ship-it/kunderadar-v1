-- Disposable synthetic fixture; never creates Auth sessions or emails.
begin;
insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values
 ('c2600000-0000-4000-8000-000000000001','feedback-person@example.invalid',now(),'{}'),
 ('c2600000-0000-4000-8000-000000000002','feedback-company@example.invalid',now(),'{}'),
 ('c2600000-0000-4000-8000-000000000003','feedback-uninvited@example.invalid',now(),'{}'),
 ('c2600000-0000-4000-8000-000000000004','feedback-operator@example.invalid',now(),'{}'),
 ('c2600000-0000-4000-8000-000000000005','feedback-mfa@example.invalid',now(),'{}');
insert into public.kr_profiles(user_id,account_type,display_name) values
 ('c2600000-0000-4000-8000-000000000001','person','Fiktiv privatkunde'),
 ('c2600000-0000-4000-8000-000000000002','company','Fiktiv virksomhed');
insert into kr_private.pilot_operators(user_id,mfa_required) values
 ('c2600000-0000-4000-8000-000000000004',false),('c2600000-0000-4000-8000-000000000005',true);
set local role anon;
do $$begin
 begin perform * from public.kr_feedback_mine_v1();raise exception 'anon reads feedback';exception when insufficient_privilege then null;end;
 begin perform * from public.kr_operator_feedback_v1('all');raise exception 'anon reads admin feedback';exception when insufficient_privilege then null;end;
 begin perform public.kr_feedback_submit_v1(gen_random_uuid(),'bug','Fiktiv testbesked');raise exception 'anon submission';exception when insufficient_privilege then null;end;
 begin perform public.kr_operator_feedback_status_v1(gen_random_uuid(),'new','resolved');raise exception 'anon changes status';exception when insufficient_privilege then null;end;
end$$;
set local role authenticated;
select set_config('request.jwt.claim.sub','c2600000-0000-4000-8000-000000000003',true);
do $$begin
 begin perform public.kr_feedback_submit_v1(gen_random_uuid(),'bug','Fiktiv testbesked');raise exception 'uninvited submission';exception when insufficient_privilege then null;end;
 begin perform * from public.kr_feedback_mine_v1();raise exception 'uninvited listing';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c2600000-0000-4000-8000-000000000001',true);
do $$declare a uuid;b uuid;begin
 a:=public.kr_feedback_submit_v1('c2610000-0000-4000-8000-000000000001','idea','Fiktivt privat forslag');
 b:=public.kr_feedback_submit_v1('c2610000-0000-4000-8000-000000000001','idea','Fiktivt privat forslag');
 if a<>b or (select count(*) from public.kr_feedback_mine_v1())<>1 then raise exception 'retry duplication';end if;
 perform set_config('kr.feedback_test_person',a::text,true);
 begin perform public.kr_feedback_submit_v1('c2610000-0000-4000-8000-000000000001','idea','Ændret fiktivt forslag');raise exception 'request reuse';exception when invalid_parameter_value then null;end;
 begin perform public.kr_feedback_submit_v1(gen_random_uuid(),'invalid','Fiktiv testbesked');raise exception 'invalid category';exception when invalid_parameter_value then null;end;
 begin perform public.kr_feedback_submit_v1(gen_random_uuid(),'bug','kort');raise exception 'short text';exception when invalid_parameter_value then null;end;
 begin perform public.kr_feedback_submit_v1(gen_random_uuid(),'bug',repeat('x',1001));raise exception 'long text';exception when invalid_parameter_value then null;end;
 begin perform * from kr_private.pilot_feedback;raise exception 'direct table read';exception when insufficient_privilege then null;end;
 begin perform * from public.kr_operator_feedback_v1('all');raise exception 'private user sees queue';exception when insufficient_privilege then null;end;
 begin perform public.kr_operator_feedback_status_v1(a,'new','resolved');raise exception 'private user changes status';exception when insufficient_privilege then null;end;
 perform public.kr_feedback_submit_v1(gen_random_uuid(),'bug','Anden fiktive testbesked');
 perform public.kr_feedback_submit_v1(gen_random_uuid(),'other','Tredje fiktive testbesked');
 begin perform public.kr_feedback_submit_v1(gen_random_uuid(),'bug','Fjerde fiktive testbesked');raise exception 'rate limit bypass';exception when invalid_parameter_value then null;end;
 if public.kr_feedback_submit_v1('c2610000-0000-4000-8000-000000000001','idea','Fiktivt privat forslag')<>a then raise exception 'retry blocked by limit';end if;
end$$;
select set_config('request.jwt.claim.sub','c2600000-0000-4000-8000-000000000002',true);
do $$declare x uuid;begin
 if exists(select 1 from public.kr_feedback_mine_v1()) then raise exception 'other user sees feedback';end if;
 x:=public.kr_feedback_submit_v1(gen_random_uuid(),'bug','Fiktiv virksomhedsfejl');
 perform set_config('kr.feedback_test_company',x::text,true);
 if not exists(select 1 from public.kr_feedback_mine_v1() where id=x and account_type='company' and status='new') or (select count(*) from public.kr_feedback_mine_v1())<>1 then raise exception 'pending company feedback';end if;
 begin perform public.kr_operator_feedback_status_v1(current_setting('kr.feedback_test_person')::uuid,'new','resolved');raise exception 'company changes other status';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c2600000-0000-4000-8000-000000000005',true);
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
do $$begin
 begin perform * from public.kr_operator_feedback_v1('all');raise exception 'MFA bypass';exception when insufficient_privilege then null;end;
 begin perform public.kr_operator_feedback_status_v1(current_setting('kr.feedback_test_person')::uuid,'new','resolved');raise exception 'MFA status bypass';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c2600000-0000-4000-8000-000000000004',true);
do $$declare x uuid:=current_setting('kr.feedback_test_person')::uuid;begin
 if (select count(*) from public.kr_operator_feedback_v1('new') where id in (x,current_setting('kr.feedback_test_company')::uuid))<>2 then raise exception 'operator missing participant feedback';end if;
 if exists(select 1 from public.kr_operator_feedback_v1('resolved') where id=x) then raise exception 'incorrect status filter';end if;
 if public.kr_operator_feedback_status_v1(x,'new','in_review')<>'in_review' then raise exception 'review write';end if;
 if public.kr_operator_feedback_status_v1(x,'new','in_review')<>'in_review' then raise exception 'review retry';end if;
 begin perform public.kr_operator_feedback_status_v1(x,'new','resolved');raise exception 'stale overwrite';exception when invalid_parameter_value then null;end;
 if public.kr_operator_feedback_status_v1(x,'in_review','resolved')<>'resolved' then raise exception 'resolve write';end if;
 begin perform * from public.kr_feedback_mine_v1();raise exception 'operator user route';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c2600000-0000-4000-8000-000000000001',true);
do $$begin
 if (select count(*) from public.kr_feedback_mine_v1())<>3 or not exists(select 1 from public.kr_feedback_mine_v1() where id=current_setting('kr.feedback_test_person')::uuid and status='resolved') then raise exception 'own resolved status missing';end if;
end$$;
reset role;
update kr_private.pilot_operators set enabled=false where user_id='c2600000-0000-4000-8000-000000000004';
set local role authenticated;
select set_config('request.jwt.claim.sub','c2600000-0000-4000-8000-000000000004',true);
do $$begin
 begin perform * from public.kr_operator_feedback_v1('all');raise exception 'disabled operator reads';exception when insufficient_privilege then null;end;
end$$;
reset role;
delete from public.kr_profiles where user_id='c2600000-0000-4000-8000-000000000001';
do $$begin
 if exists(select 1 from kr_private.pilot_feedback where user_id='c2600000-0000-4000-8000-000000000001') then raise exception 'missing cascade';end if;
end$$;
rollback;
select 'PASS: feedback own-only, verified participant, role isolation, admin/MFA, limits, retries, status concurrency, cascade and rollback' as result;
