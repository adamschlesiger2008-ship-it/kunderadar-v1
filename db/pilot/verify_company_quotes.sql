-- Synthetic estimates and identities; rollback always. No actual accounts or money.
begin;
insert into auth.users(id) values
 ('c2100000-0000-4000-8000-000000000001'),
 ('c2100000-0000-4000-8000-000000000002'),
 ('c2100000-0000-4000-8000-000000000003'),
 ('c2100000-0000-4000-8000-000000000004'),
 ('c2100000-0000-4000-8000-000000000005');
insert into public.kr_profiles(user_id,account_type,display_name) values
 ('c2100000-0000-4000-8000-000000000001','person','Fiktiv privatkunde'),
 ('c2100000-0000-4000-8000-000000000002','company','Fiktiv tømrer A'),
 ('c2100000-0000-4000-8000-000000000003','company','Fiktiv tømrer B'),
 ('c2100000-0000-4000-8000-000000000004','company','Fiktiv VVS'),
 ('c2100000-0000-4000-8000-000000000005','company','Fiktiv afventer');
insert into public.kr_service_listings(id,user_id,company_name,cvr,industry,work_type,city,region,contact_email,phone,public_contact_consent) values
 ('c2101000-0000-4000-8000-000000000002','c2100000-0000-4000-8000-000000000002','Fiktiv A','00001602','Tømrer','Test','Testby','Midtjylland','test@example.invalid','11111111',true),
 ('c2101000-0000-4000-8000-000000000003','c2100000-0000-4000-8000-000000000003','Fiktiv B','00001603','Tømrer','Test','Testby','Midtjylland','test@example.invalid','11111111',true),
 ('c2101000-0000-4000-8000-000000000004','c2100000-0000-4000-8000-000000000004','Fiktiv C','00001604','VVS','Test','Testby','Midtjylland','test@example.invalid','11111111',true),
 ('c2101000-0000-4000-8000-000000000005','c2100000-0000-4000-8000-000000000005','Fiktiv D','00001605','Tømrer','Test','Testby','Midtjylland','test@example.invalid','11111111',true);
update public.kr_service_listings set approved=true where cvr in ('00001602','00001603','00001604');
insert into auth.users(id) values ('c2100000-0000-4000-8000-000000000006');
insert into public.kr_profiles(user_id,account_type,display_name) values ('c2100000-0000-4000-8000-000000000006','person','Fiktiv anden kunde');
set local role anon;
do $$begin
 begin perform * from public.kr_customer_quotes_v1();raise exception 'anonymous customer read';exception when insufficient_privilege then null;end;
 begin perform * from public.kr_company_quotes_v1();raise exception 'anonymous company read';exception when insufficient_privilege then null;end;
 begin perform public.kr_company_save_quote_v1('job',gen_random_uuid(),10,'',null);raise exception 'anonymous write';exception when insufficient_privilege then null;end;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c2100000-0000-4000-8000-000000000001',true);
do $$begin
 perform public.kr_publish_job_v1('c2102000-0000-4000-8000-000000000001','Fiktiv terrasse','Fiktiv prøvebeskrivelse','Testby','Tømrer','Test','11111111',null,true);
 perform public.kr_create_inquiry_v1('c2102000-0000-4000-8000-000000000002','c2101000-0000-4000-8000-000000000002','Fiktiv forespørgsel','Fiktiv prøvebeskrivelse','Testby','11111111',null,true);
 begin perform public.kr_company_save_quote_v1('job','c2102000-0000-4000-8000-000000000001',10,'',null);raise exception 'customer company write';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c2100000-0000-4000-8000-000000000002',true);
do $$declare ver uuid; q record;begin
 ver:=public.kr_company_save_quote_v1('job','c2102000-0000-4000-8000-000000000001',2500,'Inklusive materialer',null);
 if public.kr_company_save_quote_v1('job','c2102000-0000-4000-8000-000000000001',2500,'Inklusive materialer',null)<>ver then raise exception 'retry not idempotent';end if;
 perform public.kr_company_save_quote_v1('inquiry','c2102000-0000-4000-8000-000000000002',900,'Fiktiv note',null);
 select * into q from public.kr_company_quotes_v1() where kind='job';
 perform set_config('kr.test.quote_a',q.quote_id::text,true);
 perform set_config('kr.test.version_a',q.version::text,true);
 if (select count(*) from public.kr_company_quotes_v1())<>2 or exists(select 1 from public.kr_customer_quotes_v1()) then raise exception 'company read scope';end if;
 begin perform public.kr_customer_choose_quote_v1(q.quote_id,q.version,true);raise exception 'company selected';exception when insufficient_privilege then null;end;
 begin perform public.kr_company_save_quote_v1('job',q.source_id,0,'',q.version);raise exception 'invalid price';exception when invalid_parameter_value then null;end;
 begin perform public.kr_company_save_quote_v1('job',q.source_id,1,repeat('a',801),q.version);raise exception 'invalid note';exception when invalid_parameter_value then null;end;
 begin perform * from kr_private.company_quotes;raise exception 'raw read';exception when insufficient_privilege then null;end;
 begin perform * from kr_private.visible_company_quotes;raise exception 'raw view read';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c2100000-0000-4000-8000-000000000003',true);
do $$declare q record;begin
 if exists(select 1 from public.kr_company_quotes_v1()) then raise exception 'competitor leaked';end if;
 perform public.kr_company_save_quote_v1('job','c2102000-0000-4000-8000-000000000001',1900,'Anden pris',null);
 select * into q from public.kr_company_quotes_v1();
 perform set_config('kr.test.quote_b',q.quote_id::text,true);
 perform set_config('kr.test.version_b',q.version::text,true);
 if (select count(*) from public.kr_company_quotes_v1())<>1 then raise exception 'company read too broad';end if;
 begin perform public.kr_company_save_quote_v1('inquiry','c2102000-0000-4000-8000-000000000002',1,'',null);raise exception 'wrong recipient';exception when insufficient_privilege then null;end;
 begin perform public.kr_company_withdraw_quote_v1(current_setting('kr.test.quote_a')::uuid,current_setting('kr.test.version_a')::uuid);raise exception 'withdrew competitor';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c2100000-0000-4000-8000-000000000004',true);
do $$begin
 begin perform public.kr_company_save_quote_v1('job','c2102000-0000-4000-8000-000000000001',1,'',null);raise exception 'wrong branch';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c2100000-0000-4000-8000-000000000005',true);
do $$begin
 begin perform public.kr_company_save_quote_v1('job','c2102000-0000-4000-8000-000000000001',1,'',null);raise exception 'pending company';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c2100000-0000-4000-8000-000000000006',true);
do $$begin
 if exists(select 1 from public.kr_customer_quotes_v1()) then raise exception 'other customer read';end if;
 begin perform public.kr_customer_choose_quote_v1(current_setting('kr.test.quote_a')::uuid,current_setting('kr.test.version_a')::uuid,true);raise exception 'other customer selected';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c2100000-0000-4000-8000-000000000001',true);
do $$begin
 if (select count(*) from public.kr_customer_quotes_v1())<>3 or (select min(price_dkk) from public.kr_customer_quotes_v1() where kind='job')<>1900 then raise exception 'comparison incomplete';end if;
 perform public.kr_customer_choose_quote_v1(current_setting('kr.test.quote_a')::uuid,current_setting('kr.test.version_a')::uuid,true);
 perform public.kr_customer_choose_quote_v1(current_setting('kr.test.quote_b')::uuid,current_setting('kr.test.version_b')::uuid,true);
 if (select count(*) from public.kr_customer_quotes_v1() where interested)<>1 or not exists(select 1 from public.kr_customer_quotes_v1() where quote_id=current_setting('kr.test.quote_b')::uuid and interested) then raise exception 'selection exclusivity';end if;
end$$;
select set_config('request.jwt.claim.sub','c2100000-0000-4000-8000-000000000003',true);
do $$declare ver uuid;begin
 if not exists(select 1 from public.kr_company_quotes_v1() where interested) then raise exception 'interest not visible';end if;
 ver:=public.kr_company_save_quote_v1('job','c2102000-0000-4000-8000-000000000001',2100,'Ny pris',current_setting('kr.test.version_b')::uuid);
 if ver=current_setting('kr.test.version_b')::uuid or exists(select 1 from public.kr_company_quotes_v1() where interested) then raise exception 'revision not invalidated';end if;
 perform set_config('kr.test.version_b2',ver::text,true);
 begin perform public.kr_company_save_quote_v1('job','c2102000-0000-4000-8000-000000000001',2200,'Stale',current_setting('kr.test.version_b')::uuid);raise exception 'stale edit';exception when serialization_failure then null;end;
end$$;
select set_config('request.jwt.claim.sub','c2100000-0000-4000-8000-000000000001',true);
do $$begin
 begin perform public.kr_customer_choose_quote_v1(current_setting('kr.test.quote_b')::uuid,current_setting('kr.test.version_b')::uuid,true);raise exception 'stale selection';exception when serialization_failure then null;end;
 perform public.kr_customer_choose_quote_v1(current_setting('kr.test.quote_b')::uuid,current_setting('kr.test.version_b2')::uuid,true);
 perform public.kr_customer_choose_quote_v1(current_setting('kr.test.quote_b')::uuid,current_setting('kr.test.version_b2')::uuid,false);
 if exists(select 1 from public.kr_customer_quotes_v1() where interested) then raise exception 'clear interest';end if;
end$$;
select set_config('request.jwt.claim.sub','c2100000-0000-4000-8000-000000000003',true);
do $$begin
 if not public.kr_company_withdraw_quote_v1(current_setting('kr.test.quote_b')::uuid,current_setting('kr.test.version_b2')::uuid) then raise exception 'withdraw failed';end if;
 if exists(select 1 from public.kr_company_quotes_v1()) then raise exception 'withdraw visible';end if;
end$$;
reset role;
update public.kr_service_listings set subscription_until=now()-interval '1 hour' where cvr='00001602';
set local role authenticated;
select set_config('request.jwt.claim.sub','c2100000-0000-4000-8000-000000000001',true);
do $$begin
 if exists(select 1 from public.kr_customer_quotes_v1()) then raise exception 'expired estimate leaked';end if;
end$$;
select set_config('request.jwt.claim.sub','c2100000-0000-4000-8000-000000000002',true);
do $$begin
 if exists(select 1 from public.kr_company_quotes_v1()) then raise exception 'expired own read';end if;
 begin perform public.kr_company_save_quote_v1('job','c2102000-0000-4000-8000-000000000001',1,'',null);raise exception 'expired write';exception when insufficient_privilege then null;end;
 update public.kr_service_listings set cvr='00001609' where user_id=auth.uid();
end$$;
reset role;
update public.kr_service_listings set approved=true where cvr='00001609';
set local role authenticated;
select set_config('request.jwt.claim.sub','c2100000-0000-4000-8000-000000000002',true);
do $$begin
 if exists(select 1 from public.kr_company_quotes_v1()) then raise exception 'previous identity inherited estimate';end if;
 begin perform public.kr_company_save_quote_v1('inquiry','c2102000-0000-4000-8000-000000000002',1,'',null);raise exception 'previous inquiry inherited';exception when insufficient_privilege then null;end;
 perform public.kr_company_save_quote_v1('job','c2102000-0000-4000-8000-000000000001',15,'Ny identitet',null);
end$$;
select set_config('request.jwt.claim.sub','c2100000-0000-4000-8000-000000000001',true);
do $$begin
 if (select count(*) from public.kr_customer_quotes_v1())<>1 then raise exception 'old identity visible';end if;
 if not public.kr_close_job_v1('c2102000-0000-4000-8000-000000000001') or not public.kr_close_inquiry_v1('c2102000-0000-4000-8000-000000000002') then raise exception 'close fixture';end if;
 if exists(select 1 from public.kr_customer_quotes_v1()) then raise exception 'closed estimate visible';end if;
end$$;
select set_config('request.jwt.claim.sub','c2100000-0000-4000-8000-000000000002',true);
do $$begin
 if exists(select 1 from public.kr_company_quotes_v1()) then raise exception 'closed company read';end if;
 begin perform public.kr_company_save_quote_v1('job','c2102000-0000-4000-8000-000000000001',20,'',null);raise exception 'closed write';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c2100000-0000-4000-8000-000000000001',true);
do $$begin
 if not public.kr_delete_closed_job_v1('c2102000-0000-4000-8000-000000000001') or not public.kr_delete_closed_inquiry_v1('c2102000-0000-4000-8000-000000000002') then raise exception 'delete fixture';end if;
end$$;
reset role;
do $$begin
 if exists(select 1 from kr_private.company_quotes where job_id='c2102000-0000-4000-8000-000000000001' or inquiry_id='c2102000-0000-4000-8000-000000000002') then raise exception 'cascade failed';end if;
end$$;
select 'PASS: isolated estimates, comparison, interest, revision, withdrawal, identity, expiry and cascade' as result;
rollback;
