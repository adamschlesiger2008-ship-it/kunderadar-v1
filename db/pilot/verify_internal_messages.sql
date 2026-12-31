-- Synthetic conversations only. Entire test rolls back.
begin;
insert into auth.users(id) values
 ('c2200000-0000-4000-8000-000000000001'),
 ('c2200000-0000-4000-8000-000000000002'),
 ('c2200000-0000-4000-8000-000000000003'),
 ('c2200000-0000-4000-8000-000000000004'),
 ('c2200000-0000-4000-8000-000000000005');
insert into public.kr_profiles(user_id,account_type,display_name) values
 ('c2200000-0000-4000-8000-000000000001','person','Fiktiv privatkunde'),
 ('c2200000-0000-4000-8000-000000000002','company','Fiktiv tømrer A'),
 ('c2200000-0000-4000-8000-000000000003','company','Fiktiv tømrer B'),
 ('c2200000-0000-4000-8000-000000000004','company','Fiktiv VVS'),
 ('c2200000-0000-4000-8000-000000000005','company','Fiktiv afventer');
insert into public.kr_service_listings(id,user_id,company_name,cvr,industry,work_type,city,region,contact_email,phone,public_contact_consent) values
 ('c2201000-0000-4000-8000-000000000002','c2200000-0000-4000-8000-000000000002','Fiktiv A','00001702','Tømrer','Test','Testby','Midtjylland','test@example.invalid','11111111',true),
 ('c2201000-0000-4000-8000-000000000003','c2200000-0000-4000-8000-000000000003','Fiktiv B','00001703','Tømrer','Test','Testby','Midtjylland','test@example.invalid','11111111',true),
 ('c2201000-0000-4000-8000-000000000004','c2200000-0000-4000-8000-000000000004','Fiktiv C','00001704','VVS','Test','Testby','Midtjylland','test@example.invalid','11111111',true),
 ('c2201000-0000-4000-8000-000000000005','c2200000-0000-4000-8000-000000000005','Fiktiv D','00001705','Tømrer','Test','Testby','Midtjylland','test@example.invalid','11111111',true);
update public.kr_service_listings set approved=true where cvr in ('00001702','00001703','00001704');
insert into auth.users(id) values ('c2200000-0000-4000-8000-000000000006');
insert into public.kr_profiles(user_id,account_type,display_name) values ('c2200000-0000-4000-8000-000000000006','person','Fiktiv anden kunde');
set local role anon;
do $$begin
 begin perform * from public.kr_message_inbox_v1();raise exception 'anonymous inbox';exception when insufficient_privilege then null;end;
 begin perform * from public.kr_message_thread_v1(gen_random_uuid(),null);raise exception 'anonymous messages';exception when insufficient_privilege then null;end;
 begin perform public.kr_message_start_v1('job',gen_random_uuid(),gen_random_uuid());raise exception 'anonymous start';exception when insufficient_privilege then null;end;
 begin perform public.kr_message_send_v1(gen_random_uuid(),gen_random_uuid(),'Test');raise exception 'anonymous write';exception when insufficient_privilege then null;end;
 begin perform public.kr_message_mark_read_v1(gen_random_uuid(),array[]::uuid[]);raise exception 'anonymous mark';exception when insufficient_privilege then null;end;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c2200000-0000-4000-8000-000000000001',true);
do $$begin
 perform public.kr_publish_job_v1('c2202000-0000-4000-8000-000000000001','Fiktiv terrasse','Fiktiv prøvebeskrivelse','Testby','Tømrer','Test','11111111',null,true);
 perform public.kr_create_inquiry_v1('c2202000-0000-4000-8000-000000000002','c2201000-0000-4000-8000-000000000002','Fiktiv forespørgsel','Fiktiv prøvebeskrivelse','Testby','11111111',null,true);
 begin perform public.kr_message_start_v1('job','c2202000-0000-4000-8000-000000000001',null);raise exception 'job no quote';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c2200000-0000-4000-8000-000000000006',true);
do $$begin
 perform public.kr_publish_job_v1('c2202000-0000-4000-8000-000000000003','Anden privat opgave','Fiktiv prøvebeskrivelse','Testby','Tømrer','Test','11111111',null,true);
 begin perform public.kr_message_start_v1('inquiry','c2202000-0000-4000-8000-000000000002',null);raise exception 'other inquiry start';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c2200000-0000-4000-8000-000000000002',true);
do $$declare t uuid; q record; m uuid;begin
 perform public.kr_company_save_quote_v1('job','c2202000-0000-4000-8000-000000000001',2500,'Fiktiv pris',null);
 select * into q from public.kr_company_quotes_v1();
 perform set_config('kr.test.quote_a',q.quote_id::text,true);
 t:=public.kr_message_start_v1('job',q.source_id,q.quote_id);
 perform set_config('kr.test.thread_a',t::text,true);
 if public.kr_message_start_v1('job',q.source_id,q.quote_id)<>t then raise exception 'duplicate thread';end if;
 m:=public.kr_message_send_v1(t,'c2203000-0000-4000-8000-000000000001','Fiktivt svar A');
 perform set_config('kr.test.msg_a',m::text,true);
 if public.kr_message_send_v1(t,'c2203000-0000-4000-8000-000000000001','Fiktivt svar A')<>m then raise exception 'duplicate message';end if;
 begin perform public.kr_message_send_v1(t,'c2203000-0000-4000-8000-000000000001','Andet indhold');raise exception 'request reused';exception when invalid_parameter_value then null;end;
 if (select count(*) from public.kr_message_thread_v1(t,null))<>1 then raise exception 'message duplicated';end if;
 if not exists(select 1 from public.kr_message_thread_v1(t,null) where direction='mine' and not unread) then raise exception 'sender direction';end if;
 if not exists(select 1 from public.kr_message_inbox_v1() where thread_id=t and counterpart='Privatkunde' and unread_count=0) then raise exception 'company inbox';end if;
 if public.kr_message_mark_read_v1(t,array[m])<>0 then raise exception 'sender marked own message';end if;
 begin perform public.kr_message_send_v1(t,gen_random_uuid(),'   ');raise exception 'blank message';exception when invalid_parameter_value then null;end;
 begin perform public.kr_message_send_v1(t,gen_random_uuid(),repeat('x',1501));raise exception 'oversize message';exception when invalid_parameter_value then null;end;
 begin perform * from kr_private.thread_messages;raise exception 'raw messages visible';exception when insufficient_privilege then null;end;
 begin perform * from kr_private.message_threads;raise exception 'raw threads visible';exception when insufficient_privilege then null;end;
 begin perform * from kr_private.visible_message_threads;raise exception 'raw view visible';exception when insufficient_privilege then null;end;
 begin perform kr_message_api.lock_participant(t);raise exception 'internal helper executable';exception when insufficient_privilege then null;end;
 t:=public.kr_message_start_v1('inquiry','c2202000-0000-4000-8000-000000000002',null);
 perform set_config('kr.test.thread_inquiry',t::text,true);
 perform public.kr_message_send_v1(t,gen_random_uuid(),'Fiktivt svar på direkte henvendelse');
end$$;
select set_config('request.jwt.claim.sub','c2200000-0000-4000-8000-000000000003',true);
do $$declare q record;t uuid;begin
 if exists(select 1 from public.kr_message_inbox_v1()) then raise exception 'competitor inbox';end if;
 begin perform public.kr_message_start_v1('job','c2202000-0000-4000-8000-000000000001',current_setting('kr.test.quote_a')::uuid);raise exception 'competitor quote start';exception when insufficient_privilege then null;end;
 begin perform public.kr_message_start_v1('inquiry','c2202000-0000-4000-8000-000000000002',null);raise exception 'wrong direct recipient';exception when insufficient_privilege then null;end;
 begin perform * from public.kr_message_thread_v1(current_setting('kr.test.thread_a')::uuid,null);raise exception 'competitor read';exception when insufficient_privilege then null;end;
 begin perform public.kr_message_send_v1(current_setting('kr.test.thread_a')::uuid,gen_random_uuid(),'Fiktiv');raise exception 'competitor send';exception when insufficient_privilege then null;end;
 begin perform public.kr_message_mark_read_v1(current_setting('kr.test.thread_a')::uuid,array[current_setting('kr.test.msg_a')::uuid]);raise exception 'competitor mark';exception when insufficient_privilege then null;end;
 perform public.kr_company_save_quote_v1('job','c2202000-0000-4000-8000-000000000001',1900,'Fiktiv pris B',null);
 select * into q from public.kr_company_quotes_v1();
 perform set_config('kr.test.quote_b',q.quote_id::text,true);
 t:=public.kr_message_start_v1('job',q.source_id,q.quote_id);
 perform set_config('kr.test.thread_b',t::text,true);
 perform set_config('kr.test.msg_b',public.kr_message_send_v1(t,gen_random_uuid(),'Fiktivt svar B')::text,true);
 if (select count(*) from public.kr_message_inbox_v1())<>1 then raise exception 'competitor visibility';end if;
end$$;
select set_config('request.jwt.claim.sub','c2200000-0000-4000-8000-000000000005',true);
do $$begin
 begin perform public.kr_message_start_v1('job','c2202000-0000-4000-8000-000000000001',current_setting('kr.test.quote_a')::uuid);raise exception 'unapproved company';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c2200000-0000-4000-8000-000000000006',true);
do $$begin
 if exists(select 1 from public.kr_message_inbox_v1()) then raise exception 'other customer inbox';end if;
 begin perform public.kr_message_start_v1('job','c2202000-0000-4000-8000-000000000001',current_setting('kr.test.quote_a')::uuid);raise exception 'other customer start';exception when insufficient_privilege then null;end;
 begin perform * from public.kr_message_thread_v1(current_setting('kr.test.thread_a')::uuid,null);raise exception 'other customer read';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c2200000-0000-4000-8000-000000000001',true);
do $$declare t uuid:=current_setting('kr.test.thread_a')::uuid;m uuid:=current_setting('kr.test.msg_a')::uuid;begin
 if (select count(*) from public.kr_message_inbox_v1())<>3 or (select sum(unread_count) from public.kr_message_inbox_v1())<>3 then raise exception 'wrong customer unread';end if;
 if public.kr_message_start_v1('job','c2202000-0000-4000-8000-000000000001',current_setting('kr.test.quote_a')::uuid)<>t then raise exception 'customer did not reopen same thread';end if;
 if not exists(select 1 from public.kr_message_thread_v1(t,null) where message_id=m and direction='theirs' and unread) then raise exception 'incoming unread';end if;
 if public.kr_message_mark_read_v1(t,array[current_setting('kr.test.msg_b')::uuid])<>0 then raise exception 'marked competing conversation';end if;
 if public.kr_message_mark_read_v1(t,array[m])<>1 or public.kr_message_mark_read_v1(t,array[m])<>0 then raise exception 'read receipt idempotency';end if;
 if (select sum(unread_count) from public.kr_message_inbox_v1())<>2 then raise exception 'unread count after mark';end if;
 perform set_config('kr.test.reply',public.kr_message_send_v1(t,gen_random_uuid(),'Fiktivt kundesvar')::text,true);
 begin perform * from public.kr_message_thread_v1(t,current_setting('kr.test.msg_b')::uuid);raise exception 'foreign cursor';exception when invalid_parameter_value then null;end;
end$$;
select set_config('request.jwt.claim.sub','c2200000-0000-4000-8000-000000000002',true);
do $$declare t uuid:=current_setting('kr.test.thread_a')::uuid;mv uuid; q record;begin
 if not exists(select 1 from public.kr_message_inbox_v1() where thread_id=t and unread_count=1) then raise exception 'company notification missing';end if;
 -- New unread message after an earlier page was loaded: marking the previous
 -- exact IDs must not mark the new message.
 select * into q from public.kr_company_quotes_v1() where kind='job';
 perform public.kr_company_withdraw_quote_v1(q.quote_id,q.version);
 if not exists(select 1 from public.kr_message_inbox_v1() where thread_id=t) then raise exception 'withdrawal unexpectedly erased conversation';end if;
 mv:=public.kr_message_send_v1(t,gen_random_uuid(),'Fiktiv opfølgning efter tilbagetrækning');
 perform set_config('kr.test.new_message',mv::text,true);
end$$;
select set_config('request.jwt.claim.sub','c2200000-0000-4000-8000-000000000001',true);
do $$declare t uuid:=current_setting('kr.test.thread_a')::uuid;begin
 if public.kr_message_mark_read_v1(t,array[current_setting('kr.test.msg_a')::uuid])<>0 then raise exception 'old receipt changed';end if;
 if not exists(select 1 from public.kr_message_thread_v1(t,null) where message_id=current_setting('kr.test.new_message')::uuid and unread) then raise exception 'new message accidentally marked';end if;
end$$;
reset role;
-- Seed additional old fake rows only in this rolled-back fixture, to exercise
-- pagination without deliberately sending real traffic or hitting rate limits.
insert into kr_private.thread_messages(thread_id,sender,request_id,body,created_at)
select current_setting('kr.test.thread_a')::uuid,'company',gen_random_uuid(),'Fiktiv ældre besked '||n,now()-interval '1 day'-n*interval '1 second'
from generate_series(1,51) n;
set local role authenticated;
select set_config('request.jwt.claim.sub','c2200000-0000-4000-8000-000000000001',true);
do $$declare t uuid:=current_setting('kr.test.thread_a')::uuid;cur uuid; ids uuid[];begin
 if (select count(*) from public.kr_message_thread_v1(t,null))<>50 then raise exception 'page length';end if;
 select message_id into cur from public.kr_message_thread_v1(t,null) offset 49 limit 1;
 if (select count(*) from public.kr_message_thread_v1(t,cur))<>4 then raise exception 'older page missing or duplicate';end if;
 select array_agg(message_id) into ids from public.kr_message_thread_v1(t,null) where unread;
 perform public.kr_message_mark_read_v1(t,ids);
 if not exists(select 1 from public.kr_message_inbox_v1() where thread_id=t and unread_count=4) then raise exception 'unread older page lost';end if;
 select array_agg(message_id) into ids from public.kr_message_thread_v1(t,cur) where unread;
 perform public.kr_message_mark_read_v1(t,ids);
 if not exists(select 1 from public.kr_message_inbox_v1() where thread_id=t and unread_count=0) then raise exception 'older mark failed';end if;
end$$;
reset role;
update public.kr_service_listings set subscription_until=now()-interval '1 hour' where cvr='00001702';
set local role authenticated;
select set_config('request.jwt.claim.sub','c2200000-0000-4000-8000-000000000001',true);
do $$begin
 if (select count(*) from public.kr_message_inbox_v1())<>1 then raise exception 'expired conversation visibility';end if;
 begin perform * from public.kr_message_thread_v1(current_setting('kr.test.thread_a')::uuid,null);raise exception 'expired read';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c2200000-0000-4000-8000-000000000002',true);
do $$begin
 if exists(select 1 from public.kr_message_inbox_v1()) then raise exception 'expired company inbox';end if;
 begin perform public.kr_message_send_v1(current_setting('kr.test.thread_a')::uuid,gen_random_uuid(),'Test');raise exception 'expired send';exception when insufficient_privilege then null;end;
 update public.kr_service_listings set cvr='00001709' where user_id=auth.uid();
end$$;
reset role;
update public.kr_service_listings set approved=true where cvr='00001709';
set local role authenticated;
select set_config('request.jwt.claim.sub','c2200000-0000-4000-8000-000000000002',true);
do $$begin
 if exists(select 1 from public.kr_message_inbox_v1()) then raise exception 'CVR inherited conversation';end if;
 begin perform public.kr_message_start_v1('inquiry','c2202000-0000-4000-8000-000000000002',null);raise exception 'old identity inquiry';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c2200000-0000-4000-8000-000000000001',true);
do $$begin
 if not public.kr_close_job_v1('c2202000-0000-4000-8000-000000000001') or not public.kr_close_inquiry_v1('c2202000-0000-4000-8000-000000000002') then raise exception 'close fixture';end if;
 if exists(select 1 from public.kr_message_inbox_v1()) then raise exception 'closed conversation visible';end if;
 begin perform public.kr_message_mark_read_v1(current_setting('kr.test.thread_b')::uuid,array[current_setting('kr.test.msg_b')::uuid]);raise exception 'closed receipt';exception when insufficient_privilege then null;end;
 if not public.kr_delete_closed_job_v1('c2202000-0000-4000-8000-000000000001') or not public.kr_delete_closed_inquiry_v1('c2202000-0000-4000-8000-000000000002') then raise exception 'delete fixture';end if;
end$$;
reset role;
do $$begin
 if exists(select 1 from kr_private.message_threads where job_id='c2202000-0000-4000-8000-000000000001' or inquiry_id='c2202000-0000-4000-8000-000000000002')
 or exists(select 1 from kr_private.thread_messages where thread_id in (current_setting('kr.test.thread_a')::uuid,current_setting('kr.test.thread_b')::uuid,current_setting('kr.test.thread_inquiry')::uuid)) then raise exception 'message cascade failed';end if;
end$$;
select 'PASS: private threads, exact participants, idempotency, unread receipts, pagination, expiry, CVR and cascade' as result;
rollback;
