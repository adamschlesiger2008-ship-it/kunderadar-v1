-- Disposable billing test: all synthetic companies, subscriptions and receipts roll back.
begin;
insert into auth.users(id) values
 ('c1900000-0000-4000-8000-000000000001'),
 ('c1900000-0000-4000-8000-000000000002'),
 ('c1900000-0000-4000-8000-000000000003'),
 ('c1900000-0000-4000-8000-000000000004');
insert into kr_private.pilot_operators(user_id) values('c1900000-0000-4000-8000-000000000001');
insert into public.kr_profiles(user_id,account_type,display_name) values
 ('c1900000-0000-4000-8000-000000000002','company','Fiktiv billing 2'),
 ('c1900000-0000-4000-8000-000000000003','company','Fiktiv billing 3'),
 ('c1900000-0000-4000-8000-000000000004','company','Fiktiv billing 4');
insert into public.kr_service_listings(id,user_id,company_name,cvr,industry,work_type,city,region,contact_email,phone,public_contact_consent) values
 ('c1910000-0000-4000-8000-000000000002','c1900000-0000-4000-8000-000000000002','Fiktiv billing 2','00001902','Tømrer','Test','Testby','Midtjylland','test@example.invalid','11111111',true),
 ('c1910000-0000-4000-8000-000000000003','c1900000-0000-4000-8000-000000000003','Fiktiv billing 3','00001903','Tømrer','Test','Testby','Midtjylland','test@example.invalid','11111111',true),
 ('c1910000-0000-4000-8000-000000000004','c1900000-0000-4000-8000-000000000004','Fiktiv billing 4','00001904','Tømrer','Test','Testby','Midtjylland','test@example.invalid','11111111',true);
update public.kr_service_listings set approved=true where id='c1910000-0000-4000-8000-000000000004';

set local role anon;
do $$begin
 begin perform * from public.kr_billing_summary_v1('live'); raise exception 'anonymous billing summary'; exception when insufficient_privilege then null; end;
 begin perform * from public.kr_billing_rows_v1('live','all',null,'',0); raise exception 'anonymous billing rows'; exception when insufficient_privilege then null; end;
 begin perform * from public.kr_billing_settings_v1(); raise exception 'anonymous billing settings'; exception when insufficient_privilege then null; end;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c1900000-0000-4000-8000-000000000002',true);
do $$begin
 begin perform * from public.kr_billing_summary_v1('live'); raise exception 'company billing summary'; exception when insufficient_privilege then null; end;
 begin perform * from public.kr_billing_rows_v1('test','all',null,'',0); raise exception 'company billing rows'; exception when insufficient_privilege then null; end;
 begin perform * from public.kr_billing_plans_v1('live'); raise exception 'company plan revenue'; exception when insufficient_privilege then null; end;
 begin perform public.kr_billing_test_action_v1('c1920000-0000-4000-8000-000000000001','c1910000-0000-4000-8000-000000000002',(select identity_version from public.kr_service_listings where id='c1910000-0000-4000-8000-000000000002'),'start','intro'); raise exception 'company test action'; exception when insufficient_privilege then null; end;
 begin perform * from kr_private.billing_receipts; raise exception 'raw receipt access'; exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','c1900000-0000-4000-8000-000000000001',true);
do $$declare a uuid;b uuid; begin
 if not exists(select 1 from public.kr_billing_settings_v1() where test_enabled and not customer_mode and not processor_connected) then raise exception 'initial billing settings'; end if;
 if not exists(select 1 from public.kr_billing_summary_v1('live') where paying_count=0 and mrr_ore=0 and received_month_ore=0 and trial_count=1 and not_paying_count=2) then raise exception 'initial live totals'; end if;
 if (select count(*) from public.kr_billing_plans_v1('live'))<>4 then raise exception 'plan catalog'; end if;
 select identity_version into a from public.kr_billing_rows_v1('test','all',null,'',0) where listing_id='c1910000-0000-4000-8000-000000000002';
 select identity_version into b from public.kr_billing_rows_v1('test','all',null,'',0) where listing_id='c1910000-0000-4000-8000-000000000003';
 if public.kr_billing_test_action_v1('c1920000-0000-4000-8000-000000000001','c1910000-0000-4000-8000-000000000002',a,'start','basis')<>'paying' then raise exception 'test start A'; end if;
 if public.kr_billing_test_action_v1('c1920000-0000-4000-8000-000000000001','c1910000-0000-4000-8000-000000000002',a,'start','basis')<>'paying' then raise exception 'test retry'; end if;
 begin perform public.kr_billing_test_action_v1('c1920000-0000-4000-8000-000000000001','c1910000-0000-4000-8000-000000000002',a,'start','pro'); raise exception 'changed retry'; exception when invalid_parameter_value then null; end;
 if public.kr_billing_test_action_v1('c1920000-0000-4000-8000-000000000002','c1910000-0000-4000-8000-000000000003',b,'start','pro')<>'paying' then raise exception 'test start B'; end if;
 if public.kr_billing_test_action_v1('c1920000-0000-4000-8000-000000000003','c1910000-0000-4000-8000-000000000003',b,'cancel',null)<>'former' then raise exception 'test cancel'; end if;
 if not exists(select 1 from public.kr_billing_summary_v1('test') where paying_count=1 and former_count=1 and trial_count=1 and received_month_ore=59800 and mrr_ore=19900) then raise exception 'test totals after cancel'; end if;
 if not exists(select 1 from public.kr_billing_plans_v1('test') where code='basis' and paying_count=1 and mrr_ore=19900 and received_month_ore=19900) then raise exception 'basis plan totals'; end if;
 if not exists(select 1 from public.kr_billing_plans_v1('test') where code='pro' and former_count=1 and mrr_ore=0 and received_month_ore=39900) then raise exception 'pro former totals'; end if;
 if (select count(*) from public.kr_billing_rows_v1('test','former','pro','Fiktiv',0))<>1 then raise exception 'billing filters'; end if;
 if (select count(*) from public.kr_billing_rows_v1('test','paying','pro','',0))<>0 then raise exception 'wrong plan filter'; end if;
 if public.kr_billing_test_action_v1('c1920000-0000-4000-8000-000000000004','c1910000-0000-4000-8000-000000000002',a,'past_due',null)<>'past_due' then raise exception 'test past due'; end if;
 if not exists(select 1 from public.kr_billing_summary_v1('test') where paying_count=0 and past_due_count=1 and mrr_ore=0 and received_month_ore=59800) then raise exception 'past due counted as live MRR'; end if;
 if public.kr_billing_test_action_v1('c1920000-0000-4000-8000-000000000005','c1910000-0000-4000-8000-000000000002',a,'renew',null)<>'paying' then raise exception 'test renew'; end if;
 if not exists(select 1 from public.kr_billing_summary_v1('test') where paying_count=1 and mrr_ore=19900 and received_month_ore=79700) then raise exception 'renew ledger total'; end if;
 if not exists(select 1 from public.kr_billing_summary_v1('live') where paying_count=0 and former_count=0 and mrr_ore=0 and received_month_ore=0) then raise exception 'test receipts leaked into live'; end if;
end$$;
reset role;
-- Synthetic future-provider fixtures only, within rollback: demonstrate real
-- aggregates differ from test, signed credits and calendar month exclusion.
insert into kr_private.billing_subscriptions(id,listing_id,identity_version,company_name,cvr,mode,plan_code,monthly_amount_ore,status,paid_until,provider_subscription_ref)
select 'c1930000-0000-4000-8000-000000000002',id,identity_version,company_name,cvr,'live','intro',29900,'active',now()+interval '1 month','fixture-live-A' from public.kr_service_listings where id='c1910000-0000-4000-8000-000000000002';
insert into kr_private.billing_subscriptions(id,listing_id,identity_version,company_name,cvr,mode,plan_code,monthly_amount_ore,status,paid_until,provider_subscription_ref)
select 'c1930000-0000-4000-8000-000000000003',id,identity_version,company_name,cvr,'live','pro',39900,'canceled',now()-interval '1 day','fixture-live-B' from public.kr_service_listings where id='c1910000-0000-4000-8000-000000000003';
insert into kr_private.billing_receipts(subscription_id,plan_code,amount_ex_vat_ore,occurred_at,provider_event_ref) values
 ('c1930000-0000-4000-8000-000000000002','intro',29900,now(),'fixture-live-payment-A'),
 ('c1930000-0000-4000-8000-000000000003','pro',39900,now()-interval '2 months','fixture-live-payment-B'),
 ('c1930000-0000-4000-8000-000000000003','pro',-5000,now(),'fixture-live-refund-B');
set local role authenticated;
select set_config('request.jwt.claim.sub','c1900000-0000-4000-8000-000000000001',true);
do $$begin
 if not exists(select 1 from public.kr_billing_summary_v1('live') where paying_count=1 and former_count=1 and trial_count=1 and mrr_ore=29900 and received_month_ore=24900) then raise exception 'live aggregation and month net'; end if;
 if not exists(select 1 from public.kr_billing_plans_v1('live') where code='pro' and former_count=1 and received_month_ore=-5000 and mrr_ore=0) then raise exception 'plan refund'; end if;
 if not exists(select 1 from public.kr_billing_summary_v1('test') where mrr_ore=19900 and received_month_ore=79700) then raise exception 'live leaked into test'; end if;
end$$;
reset role;
-- Single owner-controlled launch gate automatically disables test reads/writes.
update kr_private.billing_config set customer_mode=true where singleton;
set local role authenticated;
select set_config('request.jwt.claim.sub','c1900000-0000-4000-8000-000000000001',true);
do $$begin
 if not exists(select 1 from public.kr_billing_settings_v1() where customer_mode and not test_enabled) then raise exception 'launch gate settings'; end if;
 begin perform * from public.kr_billing_summary_v1('test'); raise exception 'test totals after launch'; exception when insufficient_privilege then null; end;
 begin perform * from public.kr_billing_plans_v1('test'); raise exception 'test plans after launch'; exception when insufficient_privilege then null; end;
 begin perform * from public.kr_billing_rows_v1('test','all',null,'',0); raise exception 'test records after launch'; exception when insufficient_privilege then null; end;
 begin perform public.kr_billing_test_action_v1('c1920000-0000-4000-8000-000000000006','c1910000-0000-4000-8000-000000000002',gen_random_uuid(),'cancel',null); raise exception 'test write after launch'; exception when insufficient_privilege then null; end;
 if not exists(select 1 from public.kr_billing_summary_v1('live') where paying_count=1 and received_month_ore=24900) then raise exception 'live lost after launch'; end if;
end$$;
reset role;
rollback;
select 'PASS: subscription plans, paying/former/past due/trial, idempotency, exact MRR, monthly receipt/refund, test/live isolation, customer-mode lock, role isolation' as result;
