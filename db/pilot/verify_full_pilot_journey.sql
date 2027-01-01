-- Full pilot acceptance fixture: 10 hypothetical firms, 4 customers, 1
-- synthetic operator. Run ONLY on an empty isolated pilot/CI database.
-- The Auth rows, invite hashes, reviews, communications and test ledger
-- exist transactionally only. No Auth admin API, email, payment or real data.
begin;
do $$begin
 if exists(select 1 from public.kr_service_listings) or exists(select 1 from public.kr_jobs)
 or exists(select 1 from public.kr_direct_inquiries) or exists(select 1 from kr_private.company_invites)
 or exists(select 1 from kr_private.billing_subscriptions) or exists(select 1 from kr_private.message_threads)
 then raise exception 'Full pilot fixture requires an empty isolated pilot; stop';end if;
 if not exists(select 1 from kr_private.billing_config where singleton and not customer_mode and not processor_connected)
 then raise exception 'Full pilot fixture requires disconnected test billing; stop';end if;
end$$;
-- Existing account redemption path: no passwords, deliverable email or actual
-- Auth API. The service reservation/new-account path has its own fixture.
insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data)
select ('c2300000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
 'kr-full-journey-firm-'||n||'@example.invalid',now(),'{}'::jsonb from generate_series(1,10) n;
insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data)
select ('c2300000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
 'kr-full-journey-person-'||n||'@example.invalid',now(),'{}'::jsonb from generate_series(21,24) n;
insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data)
values('c2300000-0000-4000-8000-000000000090','kr-full-journey-operator@example.invalid',now(),'{}');
insert into kr_private.pilot_operators(user_id) values('c2300000-0000-4000-8000-000000000090');

set local role authenticated;
select set_config('request.jwt.claim.sub','c2300000-0000-4000-8000-000000000090',true);
do $$declare n integer;inv uuid;begin
 if public.kr_pilot_account_route_v1()<>'operator' or not public.kr_is_operator_v1() then raise exception 'operator routing';end if;
 if exists(select 1 from public.kr_message_inbox_v1()) then raise exception 'operator has ordinary inbox';end if;
 for n in 1..10 loop
  inv:=('c2340000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
  if public.kr_operator_create_invite_v1(inv,'kr-full-journey-firm-'||n||'@example.invalid','Fiktiv Pilotvirksomhed '||n,lpad(to_hex(2300+n),64,'0'),true)<>inv then
   raise exception 'invitation creation: %',n;end if;
 end loop;
 if (select count(*) from public.kr_operator_invites_v1() where invite_status='pending')<>10 then raise exception 'pending invite count';end if;
 if not exists(select 1 from public.kr_operator_activity_v1() where snapshot_at is not null and open_invites=10 and activated_invites=0 and visible_companies=0 and private_customers=0 and open_jobs=0 and open_inquiries=0 and visible_quotes=0 and visible_threads=0) then raise exception 'initial activity counts';end if;
end$$;

do $$declare n integer;uid uuid;lid uuid;branches text[]:=array['Tømrer','Tømrer','Tømrer','VVS','VVS','Mekaniker','Automekaniker','Entreprenør','Tømrer','Tømrer'];
 cities text[]:=array['Holstebro','Herning','Aarhus','Holstebro','Skive','Holstebro','Viborg','Herning','Holstebro','Holstebro'];
 postals text[]:=array['7500','7400','8000','7500','7800','7500','8800','7400','7500','7500'];
 prices integer[]:=array[475,425,650,650,550,490,null,700,400,300];begin
 for n in 1..10 loop
  uid:=('c2300000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
  perform set_config('request.jwt.claim.sub',uid::text,true);
  if not public.kr_company_redeem_invite_v1(lpad(to_hex(2300+n),64,'0')) then raise exception 'company redemption: %',n;end if;
  if public.kr_pilot_account_route_v1()<>'account' or public.kr_is_operator_v1() then raise exception 'normal company elevated: %',n;end if;
  insert into public.kr_service_listings(user_id,company_name,cvr,industry,work_type,description,city,region,postal_code,
   hourly_price_dkk_incl_vat,price_note,review_profile_url,contact_email,phone,public_contact_consent)
  values(uid,'Fiktiv Pilotvirksomhed '||n,'000023'||lpad(n::text,2,'0'),branches[n],
   'Fiktiv testkompetence','Udelukkende syntetisk testprofil',cities[n],'Midtjylland',postals[n],prices[n],
   'Fiktiv prisnote','https://dk.trustpilot.com/review/example.invalid','kr-full-journey-firm-'||n||'@example.invalid','11111111',true) returning id into lid;
  perform set_config('kr.full_listing_'||n,lid::text,true);
  if not exists(select 1 from public.kr_my_listing_review_v1() where review_status='pending') then raise exception 'new listing not pending: %',n;end if;
  if exists(select 1 from public.kr_company_dashboard_v1() where active) or exists(select 1 from public.kr_relevant_jobs_v1()) then raise exception 'pending company access: %',n;end if;
 end loop;
end$$;
select set_config('request.jwt.claim.sub','c2300000-0000-4000-8000-000000000090',true);
do $$declare n integer;q record;begin
 if (select count(*) from public.kr_operator_invites_v1() where invite_status='accepted')<>10 then raise exception 'accepted invitation count';end if;
 if (select total from public.kr_operator_counts_v1() where review_status='pending')<>10 then raise exception 'operator pending count';end if;
 for n in 1..10 loop
  select * into q from public.kr_operator_queue_v1() where id=current_setting('kr.full_listing_'||n)::uuid;
  if n=9 then
   if public.kr_operator_decide_v1(q.id,q.review_version,'request_changes','profile_incomplete',false)<>'changes_requested' then raise exception 'request changes';end if;
  elsif public.kr_operator_decide_v1(q.id,q.review_version,'approve','verified',true)<>'active' then raise exception 'approve company %',n;end if;
 end loop;
 if (select total from public.kr_operator_counts_v1() where review_status='active')<>9 then raise exception 'operator approvals';end if;
end$$;
reset role;
-- Simulate only the clock outcome of company 10's expired entitlement.
update public.kr_service_listings set subscription_until=now()-interval '1 second' where id=current_setting('kr.full_listing_10')::uuid;
set local role anon;
do $$begin
 if (select count(*) from public.kr_directory_v1)<>8 then raise exception 'catalog includes pending/expired company';end if;
 if (select count(*) from public.kr_directory_v1 where industry='Tømrer')<>3 then raise exception 'carpenter directory count';end if;
 if (select count(*) from public.kr_directory_v1 where industry in ('Mekaniker','Automekaniker'))<>2 then raise exception 'mechanic directory count';end if;
 if exists(select 1 from public.kr_directory_v1 where id in (current_setting('kr.full_listing_9')::uuid,current_setting('kr.full_listing_10')::uuid)) then raise exception 'unavailable company catalog';end if;
 begin perform * from public.kr_message_inbox_v1();raise exception 'anonymous inbox';exception when insufficient_privilege then null;end;
 begin perform * from public.kr_operator_activity_v1();raise exception 'anonymous operator activity';exception when insufficient_privilege then null;end;
 begin perform * from public.kr_customer_quotes_v1();raise exception 'anonymous proposals';exception when insufficient_privilege then null;end;
end$$;
reset role;

-- Four private customer paths, each with a published job and an exact
-- direct inquiry. Mechanic alias is tested on the company side below.
set local role authenticated;
select set_config('request.jwt.claim.sub','c2300000-0000-4000-8000-000000000090',true);
do $$declare n integer;begin
 for n in 21..24 loop
  perform public.kr_operator_create_invite_v2(('c2340000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
   'kr-full-journey-person-'||n||'@example.invalid','Fiktiv Pilotkunde '||(n-20),lpad(to_hex(2300+n),64,'0'),true,'person');
 end loop;
 if (select count(*) from public.kr_operator_invites_v2() where account_type='person' and invite_status='pending')<>4 then raise exception 'private customer invitation count';end if;
end$$;

do $$declare n integer;uid uuid;jid uuid;iid uuid;target uuid;
 branches text[]:=array['Tømrer','VVS','Mekaniker','Entreprenør'];recipients integer[]:=array[2,4,6,8];begin
 for n in 1..4 loop
  uid:=('c2300000-0000-4000-8000-'||lpad((20+n)::text,12,'0'))::uuid;
  jid:=('c2320000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
  iid:=('c2330000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
  target:=current_setting('kr.full_listing_'||recipients[n])::uuid;
  perform set_config('request.jwt.claim.sub',uid::text,true);
  if not public.kr_pilot_redeem_invite_v1(lpad(to_hex(2320+n),64,'0')) then raise exception 'private customer invitation %',n;end if;
  if public.kr_pilot_account_route_v1()<>'account' or public.kr_is_operator_v1() then raise exception 'customer routing';end if;
  perform public.kr_publish_job_v1(jid,'Fiktiv opgave '||n,'Syntetisk opgavebeskrivelse til fuld test','7500',branches[n],'Fiktiv test','11111111',null,true);
  perform public.kr_create_inquiry_v1(iid,target,'Fiktiv direkte opgave '||n,'Syntetisk direkte testbeskrivelse','7500','11111111',null,true);
  if (select count(*) from public.kr_my_jobs_v1())<>1 or (select count(*) from public.kr_my_inquiries_v1())<>1 then raise exception 'customer own items: %',n;end if;
  if exists(select 1 from public.kr_relevant_jobs_v1()) then raise exception 'customer company lead visibility';end if;
 end loop;
end$$;

select set_config('request.jwt.claim.sub','c2300000-0000-4000-8000-000000000090',true);
do $$begin
 if not exists(select 1 from public.kr_operator_activity_v1() where private_customers=4 and visible_companies=8 and open_invites=0 and activated_invites=14 and open_jobs=4 and jobs_without_quotes=4 and open_inquiries=4 and inquiries_without_quotes=4 and visible_quotes=0 and visible_threads=0) then raise exception 'activity coverage before quotes';end if;
end$$;

-- Every active firm receives exactly one matching job, only four receive
-- direct inquiries. Every quote and conversation is a distinct pair.
do $$declare n integer;job_n integer;jid uuid;iid uuid;t uuid;q record;
 assignments integer[]:=array[1,1,1,2,2,3,3,4,1,1];
 price integer[]:=array[2500,1900,3000,3500,2800,1600,1300,5200,1,1];
 direct_recipients integer[]:=array[2,4,6,8];begin
 for n in 1..10 loop
  perform set_config('request.jwt.claim.sub',('c2300000-0000-4000-8000-'||lpad(n::text,12,'0')),true);
  job_n:=assignments[n];jid:=('c2320000-0000-4000-8000-'||lpad(job_n::text,12,'0'))::uuid;
  iid:=('c2330000-0000-4000-8000-'||lpad(job_n::text,12,'0'))::uuid;
  if n>=9 then
   if exists(select 1 from public.kr_relevant_jobs_v1()) or exists(select 1 from public.kr_job_contact_v1(jid))
   or exists(select 1 from public.kr_company_dashboard_v1() where active) then raise exception 'inactive lead/contact: %',n;end if;
   begin perform public.kr_company_save_quote_v1('job',jid,10,'Fiktiv',null);raise exception 'inactive company quote';exception when insufficient_privilege then null;end;
   continue;
  end if;
  if (select count(*) from public.kr_relevant_jobs_v1())<>1
   or not exists(select 1 from public.kr_relevant_jobs_v1() where id=jid)
   or not exists(select 1 from public.kr_company_dashboard_v1() where active and relevant_jobs=1)
   then raise exception 'branch match or overview: firm %',n;end if;
  if not exists(select 1 from public.kr_job_contact_v1(jid) where phone='11111111') then raise exception 'matching contact: %',n;end if;
  if exists(select 1 from public.kr_job_contact_v1(('c2320000-0000-4000-8000-'||lpad(((job_n%4)+1)::text,12,'0'))::uuid)) then raise exception 'other branch contact: %',n;end if;
  begin perform * from public.kr_operator_queue_v1();raise exception 'company operator access';exception when insufficient_privilege then null;end;
  begin perform * from public.kr_operator_activity_v1();raise exception 'company operator activity';exception when insufficient_privilege then null;end;
  if public.kr_company_set_lead_stage_v1('job',jid,'contacted')<>'contacted' then raise exception 'lead stage: %',n;end if;
  perform public.kr_company_save_quote_v1('job',jid,price[n],'Fiktivt prisforslag inkl. moms',null);
  if (select count(*) from public.kr_company_quotes_v1())<>1 then raise exception 'company sees competitor proposal: %',n;end if;
  select * into q from public.kr_company_quotes_v1() where kind='job';
  t:=public.kr_message_start_v1('job',jid,q.quote_id);
  perform public.kr_message_send_v1(t,gen_random_uuid(),'Fiktivt svar fra virksomhed '||n);
  if n=any(direct_recipients) then
   if public.kr_company_inquiry_count_v1()<>1 or not exists(select 1 from public.kr_company_inquiries_v1() where id=iid)
   or not exists(select 1 from public.kr_inquiry_contact_v1(iid) where phone='11111111') then raise exception 'direct recipient routing: %',n;end if;
   perform public.kr_company_save_quote_v1('inquiry',iid,price[n]+500,'Fiktiv direkte pris',null);
   t:=public.kr_message_start_v1('inquiry',iid,null);
   perform public.kr_message_send_v1(t,gen_random_uuid(),'Fiktiv direkte besked fra virksomhed '||n);
  else
   if public.kr_company_inquiry_count_v1()<>0 or exists(select 1 from public.kr_inquiry_contact_v1(iid)) then raise exception 'direct inquiry leak: %',n;end if;
   begin perform public.kr_message_start_v1('inquiry',iid,null);raise exception 'wrong direct thread';exception when insufficient_privilege then null;end;
  end if;
 end loop;
end$$;

-- Customer compares multiple prices, selects cheapest once, reads exact
-- incoming IDs and sends a non-binding reply to the selected company.
do $$declare n integer;jid uuid;iid uuid;q record;t record;ids uuid[];counts integer[]:=array[3,2,2,1];min_prices integer[]:=array[1900,2800,1300,5200];begin
 for n in 1..4 loop
  perform set_config('request.jwt.claim.sub',('c2300000-0000-4000-8000-'||lpad((20+n)::text,12,'0')),true);
  jid:=('c2320000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
  iid:=('c2330000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
  if (select count(*) from public.kr_customer_quotes_v1() where kind='job' and source_id=jid)<>counts[n]
   or (select count(*) from public.kr_customer_quotes_v1())<>counts[n]+1
   or (select count(*) from public.kr_customer_quotes_v1() where kind='inquiry' and source_id=iid)<>1
   then raise exception 'customer quote scope: %',n;end if;
  select * into q from public.kr_customer_quotes_v1() where kind='job' order by price_dkk limit 1;
  if q.price_dkk<>min_prices[n] then raise exception 'comparison minimum: %',n;end if;
  perform public.kr_customer_choose_quote_v1(q.quote_id,q.version,true);
  if (select count(*) from public.kr_customer_quotes_v1() where interested)<>1 then raise exception 'one interested proposal';end if;
  if (select count(*) from public.kr_message_inbox_v1())<>counts[n]+1
   or (select sum(unread_count) from public.kr_message_inbox_v1())<>counts[n]+1 then raise exception 'inbox/notification isolation: %',n;end if;
  for t in select * from public.kr_message_inbox_v1() loop
   select array_agg(message_id) into ids from public.kr_message_thread_v1(t.thread_id,null) where unread and direction='theirs';
   if cardinality(ids)<>1 or public.kr_message_mark_read_v1(t.thread_id,ids)<>1 then raise exception 'incoming read receipt: %',n;end if;
  end loop;
  if (select sum(unread_count) from public.kr_message_inbox_v1())<>0 then raise exception 'unread not cleared: %',n;end if;
  perform public.kr_message_send_v1(public.kr_message_start_v1('job',jid,q.quote_id),gen_random_uuid(),'Fiktivt kundesvar, ikke bindende');
  begin perform * from public.kr_billing_summary_v1('live');raise exception 'customer sees billing';exception when insufficient_privilege then null;end;
  begin perform * from public.kr_operator_activity_v1();raise exception 'customer sees activity';exception when insufficient_privilege then null;end;
 end loop;
end$$;

do $$declare n integer;expected integer;chosen integer[]:=array[2,5,7,8];begin
 for n in 1..8 loop
  perform set_config('request.jwt.claim.sub',('c2300000-0000-4000-8000-'||lpad(n::text,12,'0')),true);
  expected:=case when n=any(chosen) then 1 else 0 end;
  if (select count(*) from public.kr_company_quotes_v1() where interested)<>expected
   or coalesce((select sum(unread_count) from public.kr_message_inbox_v1()),0)<>expected then raise exception 'company choice or notification: %',n;end if;
 end loop;
end$$;

-- Synthetic subscription lifecycle through the same admin RPC used by UI.
-- Active, canceled, overdue, renewed, all 4 plan prices; no live payment.
select set_config('request.jwt.claim.sub','c2300000-0000-4000-8000-000000000090',true);
do $$declare n integer;r record;plans text[]:=array['intro','intro','basis','pro','business','pro'];begin
 if not exists(select 1 from public.kr_operator_activity_v1() where private_customers=4 and visible_companies=8 and open_invites=0 and activated_invites=14 and open_jobs=4 and jobs_without_quotes=0 and open_inquiries=4 and inquiries_without_quotes=0 and visible_quotes=12 and visible_threads=12) then raise exception 'activity after proposals and conversations';end if;
 if not exists(select 1 from public.kr_billing_summary_v1('live') where paying_count=0 and trial_count=8 and not_paying_count=2 and mrr_ore=0 and received_month_ore=0) then raise exception 'initial billing totals';end if;
 for n in 1..6 loop
  select * into r from public.kr_billing_rows_v1('test','all',null,'',0) where listing_id=current_setting('kr.full_listing_'||n)::uuid;
  if public.kr_billing_test_action_v1(gen_random_uuid(),r.listing_id,r.identity_version,'start',plans[n])<>'paying' then raise exception 'start test subscription: %',n;end if;
 end loop;
 select * into r from public.kr_billing_rows_v1('test','all',null,'',0) where listing_id=current_setting('kr.full_listing_2')::uuid;
 if public.kr_billing_test_action_v1(gen_random_uuid(),r.listing_id,r.identity_version,'cancel',null)<>'former' then raise exception 'cancel test';end if;
 select * into r from public.kr_billing_rows_v1('test','all',null,'',0) where listing_id=current_setting('kr.full_listing_4')::uuid;
 if public.kr_billing_test_action_v1(gen_random_uuid(),r.listing_id,r.identity_version,'past_due',null)<>'past_due' then raise exception 'overdue test';end if;
 select * into r from public.kr_billing_rows_v1('test','all',null,'',0) where listing_id=current_setting('kr.full_listing_3')::uuid;
 if public.kr_billing_test_action_v1(gen_random_uuid(),r.listing_id,r.identity_version,'renew',null)<>'paying' then raise exception 'renew test';end if;
 if not exists(select 1 from public.kr_billing_summary_v1('test') where paying_count=4 and former_count=1 and past_due_count=1 and trial_count=2 and not_paying_count=2 and mrr_ore=169600 and received_month_ore=259300) then raise exception 'test ledger totals';end if;
 if (select sum(mrr_ore) from public.kr_billing_plans_v1('test'))<>169600 or (select sum(received_month_ore) from public.kr_billing_plans_v1('test'))<>259300 then raise exception 'plan totals';end if;
 if not exists(select 1 from public.kr_billing_summary_v1('live') where mrr_ore=0 and received_month_ore=0 and paying_count=0 and trial_count=8) then raise exception 'test money leaked into live';end if;
 if exists(select 1 from public.kr_message_inbox_v1()) or exists(select 1 from public.kr_customer_quotes_v1()) then raise exception 'admin private account data';end if;
end$$;
select set_config('request.jwt.claim.sub','c2300000-0000-4000-8000-000000000001',true);
do $$begin
 if not exists(select 1 from public.kr_company_subscription_v1() where billing_status='trial' and plan_code is null and launch_price_ore=29900 and not processor_connected) then raise exception 'simulated payment leaked to customer company';end if;
end$$;

-- A rate-limit check confined to a synthetic existing thread.
select set_config('request.jwt.claim.sub','c2300000-0000-4000-8000-000000000008',true);
do $$declare t uuid;n integer;begin
 select thread_id into t from public.kr_message_inbox_v1() where kind='job';
 for n in 1..29 loop perform public.kr_message_send_v1(t,gen_random_uuid(),'Fiktiv belastningsbesked '||n);end loop;
 begin perform public.kr_message_send_v1(t,gen_random_uuid(),'Bør afvises');raise exception 'message rate limit bypassed';exception when invalid_parameter_value then null;end;
end$$;

-- Revoke a verified VVS company while its job and direct inquiry are open.
-- The remaining competitor must stay visible; unrelated jobs stay intact.
select set_config('request.jwt.claim.sub','c2300000-0000-4000-8000-000000000090',true);
do $$declare q record;begin
 select * into q from public.kr_operator_queue_v1() where id=current_setting('kr.full_listing_4')::uuid;
 if public.kr_operator_decide_v1(q.id,q.review_version,'revoke','verification_invalid',true)<>'revoked' then raise exception 'revoke failed';end if;
 if not exists(select 1 from public.kr_operator_activity_v1() where visible_companies=7 and open_jobs=4 and jobs_without_quotes=0 and open_inquiries=3 and inquiries_without_quotes=0 and visible_quotes=10 and visible_threads=10) then raise exception 'revoked activity visibility';end if;
end$$;
select set_config('request.jwt.claim.sub','c2300000-0000-4000-8000-000000000022',true);
do $$begin
 if (select count(*) from public.kr_customer_quotes_v1())<>1 or (select count(*) from public.kr_message_inbox_v1())<>1 then raise exception 'revoked company remained visible';end if;
 if not exists(select 1 from public.kr_customer_quotes_v1() where price_dkk=2800 and interested) then raise exception 'valid competing proposal disappeared';end if;
end$$;
select set_config('request.jwt.claim.sub','c2300000-0000-4000-8000-000000000004',true);
do $$begin
 if exists(select 1 from public.kr_relevant_jobs_v1()) or exists(select 1 from public.kr_company_quotes_v1()) or exists(select 1 from public.kr_message_inbox_v1()) then raise exception 'revoked company retains data';end if;
end$$;

-- Close and delete one customer journey: related quotes and messages must
-- cascade, the other three customers' records remain available.
select set_config('request.jwt.claim.sub','c2300000-0000-4000-8000-000000000021',true);
do $$begin
 if not public.kr_close_job_v1('c2320000-0000-4000-8000-000000000001') or not public.kr_close_inquiry_v1('c2330000-0000-4000-8000-000000000001') then raise exception 'close journey';end if;
 if exists(select 1 from public.kr_customer_quotes_v1()) or exists(select 1 from public.kr_message_inbox_v1()) then raise exception 'closed data visible';end if;
 if not public.kr_delete_closed_job_v1('c2320000-0000-4000-8000-000000000001') or not public.kr_delete_closed_inquiry_v1('c2330000-0000-4000-8000-000000000001') then raise exception 'delete journey';end if;
end$$;
select set_config('request.jwt.claim.sub','c2300000-0000-4000-8000-000000000002',true);
do $$begin
 if exists(select 1 from public.kr_relevant_jobs_v1()) or exists(select 1 from public.kr_company_quotes_v1()) or exists(select 1 from public.kr_message_inbox_v1()) or exists(select 1 from public.kr_company_lead_stages_v1()) then raise exception 'deleted source visible';end if;
end$$;
select set_config('request.jwt.claim.sub','c2300000-0000-4000-8000-000000000023',true);
do $$begin
 if (select count(*) from public.kr_customer_quotes_v1())<>3 or (select count(*) from public.kr_message_inbox_v1())<>3 then raise exception 'unrelated customer data changed';end if;
end$$;
reset role;
do $$begin
 if exists(select 1 from kr_private.company_quotes where job_id='c2320000-0000-4000-8000-000000000001' or inquiry_id='c2330000-0000-4000-8000-000000000001')
 or exists(select 1 from kr_private.message_threads where job_id='c2320000-0000-4000-8000-000000000001' or inquiry_id='c2330000-0000-4000-8000-000000000001')
 or exists(select 1 from kr_private.thread_messages m left join kr_private.message_threads t on t.id=m.thread_id where t.id is null)
 or exists(select 1 from public.kr_inquiry_contacts c where c.inquiry_id='c2330000-0000-4000-8000-000000000001') then raise exception 'cascade incomplete';end if;
 if exists(select 1 from kr_private.billing_subscriptions where mode='live') then raise exception 'unexpected live subscription';end if;
end$$;
-- Simulate the release gate transactionally only. After the flip, the
-- admin sees real-only figures (zero) even with a populated test ledger.
update kr_private.billing_config set customer_mode=true where singleton;
set local role authenticated;
select set_config('request.jwt.claim.sub','c2300000-0000-4000-8000-000000000090',true);
do $$begin
 if not exists(select 1 from public.kr_operator_activity_v1() where private_customers=4 and visible_companies=7 and open_jobs=3 and jobs_without_quotes=0 and open_inquiries=2 and inquiries_without_quotes=0 and visible_quotes=6 and visible_threads=6) then raise exception 'activity cascade/closed counts';end if;
 if not exists(select 1 from public.kr_billing_settings_v1() where customer_mode and not test_enabled and not processor_connected) then raise exception 'test release gate';end if;
 begin perform * from public.kr_billing_summary_v1('test');raise exception 'test accounting exposed after release gate';exception when insufficient_privilege then null;end;
 begin perform * from public.kr_billing_rows_v1('test','all',null,'',0);raise exception 'test subscription rows exposed after release';exception when insufficient_privilege then null;end;
 if not exists(select 1 from public.kr_billing_summary_v1('live') where paying_count=0 and mrr_ore=0 and received_month_ore=0) then raise exception 'live-only totals after release gate';end if;
end$$;
reset role;
update kr_private.pilot_operators set enabled=false where user_id='c2300000-0000-4000-8000-000000000090';
set local role authenticated;
do $$begin
 begin perform * from public.kr_operator_activity_v1();raise exception 'disabled administrator sees activity';exception when insufficient_privilege then null;end;
end$$;
reset role;
select 'PASS: activity summary, 10 firm and 4 private invitations, 10 reviews, 8 directory listings, 4 customer journeys, matching/contact, 12 proposals and chats, unread, 4 plans, simulated accounting, live-only gate, revocation, rate limit, deletion' as result;
rollback;
