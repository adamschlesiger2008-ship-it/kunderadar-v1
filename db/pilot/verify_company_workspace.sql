-- Synthetic companies and customers. Entire test rolls back, no provider calls.
begin;
insert into auth.users(id) values
 ('c1e00000-0000-4000-8000-000000000001'),
 ('c1e00000-0000-4000-8000-000000000002'),
 ('c1e00000-0000-4000-8000-000000000003'),
 ('c1e00000-0000-4000-8000-000000000004'),
 ('c1e00000-0000-4000-8000-000000000005');
insert into public.kr_profiles(user_id,account_type,display_name) values
 ('c1e00000-0000-4000-8000-000000000001','person','Fiktiv privatkunde'),
 ('c1e00000-0000-4000-8000-000000000002','company','Fiktiv tømrer A'),
 ('c1e00000-0000-4000-8000-000000000003','company','Fiktiv tømrer B'),
 ('c1e00000-0000-4000-8000-000000000004','company','Fiktiv VVS'),
 ('c1e00000-0000-4000-8000-000000000005','company','Fiktiv afventer');
insert into public.kr_service_listings(id,user_id,company_name,cvr,industry,work_type,city,region,contact_email,phone,public_contact_consent) values
 ('c1e10000-0000-4000-8000-000000000002','c1e00000-0000-4000-8000-000000000002','Fiktiv A','00001402','Tømrer','Test','Testby','Midtjylland','test@example.invalid','11111111',true),
 ('c1e10000-0000-4000-8000-000000000003','c1e00000-0000-4000-8000-000000000003','Fiktiv B','00001403','Tømrer','Test','Testby','Midtjylland','test@example.invalid','11111111',true),
 ('c1e10000-0000-4000-8000-000000000004','c1e00000-0000-4000-8000-000000000004','Fiktiv C','00001404','VVS','Test','Testby','Midtjylland','test@example.invalid','11111111',true),
 ('c1e10000-0000-4000-8000-000000000005','c1e00000-0000-4000-8000-000000000005','Fiktiv D','00001405','Tømrer','Test','Testby','Midtjylland','test@example.invalid','11111111',true);
update public.kr_service_listings set approved=true where cvr in ('00001402','00001403','00001404');
-- Both a simulated subscription for A and a genuine-mode fixture for B.
insert into kr_private.billing_subscriptions(id,listing_id,identity_version,company_name,cvr,mode,plan_code,monthly_amount_ore,status,paid_until,provider_subscription_ref)
select 'c1e30000-0000-4000-8000-000000000002',id,identity_version,company_name,cvr,'test','pro',39900,'active',now()+interval '1 month',null
from public.kr_service_listings where cvr='00001402';
insert into kr_private.billing_subscriptions(id,listing_id,identity_version,company_name,cvr,mode,plan_code,monthly_amount_ore,status,paid_until,provider_subscription_ref)
select 'c1e30000-0000-4000-8000-000000000003',id,identity_version,company_name,cvr,'live','intro',29900,'active',now()+interval '1 month','fixture-company-workspace-B'
from public.kr_service_listings where cvr='00001403';
insert into kr_private.billing_receipts(subscription_id,plan_code,amount_ex_vat_ore,provider_event_ref) values
 ('c1e30000-0000-4000-8000-000000000002','pro',39900,'fixture-workspace-test-A'),
 ('c1e30000-0000-4000-8000-000000000003','intro',29900,'fixture-workspace-live-B');
set local role anon;
do $$begin
 begin perform * from public.kr_company_lead_stages_v1();raise exception 'anonymous stages';exception when insufficient_privilege then null;end;
 begin perform * from public.kr_company_subscription_v1();raise exception 'anonymous subscription';exception when insufficient_privilege then null;end;
 begin perform public.kr_company_set_lead_stage_v1('job',gen_random_uuid(),'won');raise exception 'anonymous write';exception when insufficient_privilege then null;end;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c1e00000-0000-4000-8000-000000000001',true);
do $$begin
 perform public.kr_publish_job_v1('c1e20000-0000-4000-8000-000000000001','Fiktiv terrasse','Fiktiv prøvebeskrivelse','Testby','Tømrer','Test','11111111',null,true);
 perform public.kr_create_inquiry_v1('c1e20000-0000-4000-8000-000000000002','c1e10000-0000-4000-8000-000000000002','Fiktiv forespørgsel','Fiktiv prøvebeskrivelse','Testby','11111111',null,true);
 if exists(select 1 from public.kr_company_subscription_v1()) or exists(select 1 from public.kr_company_lead_stages_v1()) then raise exception 'private account company read';end if;
 begin perform public.kr_company_set_lead_stage_v1('job','c1e20000-0000-4000-8000-000000000001','won');raise exception 'private account write';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c1e00000-0000-4000-8000-000000000002',true);
do $$begin
 if not exists(select 1 from public.kr_company_subscription_v1() where billing_status='trial' and plan_name is null and monthly_amount_ore is null and launch_price_ore=29900 and not processor_connected) then raise exception 'simulated plan leaked or other live plan';end if;
 if public.kr_company_set_lead_stage_v1('job','c1e20000-0000-4000-8000-000000000001','contacted')<>'contacted' then raise exception 'set job stage';end if;
 if public.kr_company_set_lead_stage_v1('inquiry','c1e20000-0000-4000-8000-000000000002','quote_sent')<>'quote_sent' then raise exception 'set inquiry stage';end if;
 if (select count(*) from public.kr_company_lead_stages_v1())<>2 then raise exception 'own progress missing';end if;
 if public.kr_company_set_lead_stage_v1('job','c1e20000-0000-4000-8000-000000000001','new')<>'new' then raise exception 'reset failed';end if;
 if exists(select 1 from public.kr_company_lead_stages_v1() where kind='job') then raise exception 'reset persisted row';end if;
 perform public.kr_company_set_lead_stage_v1('job','c1e20000-0000-4000-8000-000000000001','won');
 begin perform public.kr_company_set_lead_stage_v1('job','c1e20000-0000-4000-8000-000000000001','admin');raise exception 'invalid stage';exception when invalid_parameter_value then null;end;
 begin perform * from kr_private.company_lead_work;raise exception 'raw stages';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c1e00000-0000-4000-8000-000000000003',true);
do $$begin
 if exists(select 1 from public.kr_company_lead_stages_v1()) then raise exception 'another company stage leak';end if;
 if not exists(select 1 from public.kr_company_subscription_v1() where billing_status='paying' and plan_code='intro' and monthly_amount_ore=29900) then raise exception 'own live plan missing';end if;
 perform public.kr_company_set_lead_stage_v1('job','c1e20000-0000-4000-8000-000000000001','not_relevant');
 begin perform public.kr_company_set_lead_stage_v1('inquiry','c1e20000-0000-4000-8000-000000000002','contacted');raise exception 'wrong recipient stage';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c1e00000-0000-4000-8000-000000000004',true);
do $$begin
 begin perform public.kr_company_set_lead_stage_v1('job','c1e20000-0000-4000-8000-000000000001','contacted');raise exception 'wrong branch stage';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c1e00000-0000-4000-8000-000000000005',true);
do $$begin
 begin perform public.kr_company_set_lead_stage_v1('job','c1e20000-0000-4000-8000-000000000001','contacted');raise exception 'pending company stage';exception when insufficient_privilege then null;end;
end$$;
reset role;
update public.kr_service_listings set subscription_until=now()-interval '1 hour' where cvr='00001402';
set local role authenticated;
select set_config('request.jwt.claim.sub','c1e00000-0000-4000-8000-000000000002',true);
do $$begin
 if exists(select 1 from public.kr_company_lead_stages_v1()) then raise exception 'expired stage visibility';end if;
 begin perform public.kr_company_set_lead_stage_v1('job','c1e20000-0000-4000-8000-000000000001','contacted');raise exception 'expired stage write';exception when insufficient_privilege then null;end;
 update public.kr_service_listings set cvr='00001409' where user_id=auth.uid();
end$$;
reset role;
update public.kr_service_listings set approved=true where cvr='00001409';
set local role authenticated;
select set_config('request.jwt.claim.sub','c1e00000-0000-4000-8000-000000000002',true);
do $$begin
 if exists(select 1 from public.kr_company_lead_stages_v1()) then raise exception 'CVR change inherits stages';end if;
 if not exists(select 1 from public.kr_company_subscription_v1() where billing_status='trial' and plan_code is null) then raise exception 'identity change inherits payment';end if;
 begin perform public.kr_company_set_lead_stage_v1('inquiry','c1e20000-0000-4000-8000-000000000002','won');raise exception 'old inquiry identity';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c1e00000-0000-4000-8000-000000000001',true);
do $$begin
 if not public.kr_close_job_v1('c1e20000-0000-4000-8000-000000000001') or not public.kr_close_inquiry_v1('c1e20000-0000-4000-8000-000000000002') then raise exception 'close fixture';end if;
end$$;
select set_config('request.jwt.claim.sub','c1e00000-0000-4000-8000-000000000003',true);
do $$begin
 if exists(select 1 from public.kr_company_lead_stages_v1()) then raise exception 'closed progress exposed';end if;
 begin perform public.kr_company_set_lead_stage_v1('job','c1e20000-0000-4000-8000-000000000001','won');raise exception 'closed progress write';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','c1e00000-0000-4000-8000-000000000001',true);
do $$begin
 if not public.kr_delete_closed_job_v1('c1e20000-0000-4000-8000-000000000001') or not public.kr_delete_closed_inquiry_v1('c1e20000-0000-4000-8000-000000000002') then raise exception 'delete fixture';end if;
end$$;
reset role;
do $$begin
 if exists(select 1 from kr_private.company_lead_work where job_id='c1e20000-0000-4000-8000-000000000001' or inquiry_id='c1e20000-0000-4000-8000-000000000002') then raise exception 'cascade failed';end if;
end$$;
select 'PASS: private company progress, same-branch independent states, consent, expiry, CVR, close/delete, real-only own subscription' as result;
rollback;
