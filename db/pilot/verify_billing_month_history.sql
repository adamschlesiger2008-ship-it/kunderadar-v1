-- Fictitious receipt events only in a rollback transaction. Run on empty pilot/CI.
begin;
insert into auth.users(id) values ('c1b00000-0000-4000-8000-000000000001'),('c1b00000-0000-4000-8000-000000000002');
insert into kr_private.pilot_operators(user_id) values ('c1b00000-0000-4000-8000-000000000001');
insert into kr_private.billing_subscriptions(id,listing_id,identity_version,company_name,cvr,mode,plan_code,monthly_amount_ore,status,provider_subscription_ref) values
 ('c1b10000-0000-4000-8000-000000000001','c1b20000-0000-4000-8000-000000000001','c1b30000-0000-4000-8000-000000000001','Fiktiv historik','00002101','live','pro',39900,'canceled','fixture-history-live'),
 ('c1b10000-0000-4000-8000-000000000002','c1b20000-0000-4000-8000-000000000002','c1b30000-0000-4000-8000-000000000002','Fiktiv testhistorik','00002102','test','basis',19900,'canceled',null);
-- Old introduction receipt stays attributed to introduction after plan change.
-- A refund recorded exactly before Copenhagen's month boundary stays in prior month.
with m as(select date_trunc('month',now() at time zone 'Europe/Copenhagen') v)
insert into kr_private.billing_receipts(subscription_id,plan_code,amount_ex_vat_ore,occurred_at,provider_event_ref)
select 'c1b10000-0000-4000-8000-000000000001'::uuid,'intro',29900,(v-interval '1 month') at time zone 'Europe/Copenhagen','fixture-history-old-plan' from m union all
select 'c1b10000-0000-4000-8000-000000000001'::uuid,'intro',-5000,(v-interval '1 second') at time zone 'Europe/Copenhagen','fixture-history-refund' from m union all
select 'c1b10000-0000-4000-8000-000000000001'::uuid,'pro',39900,v at time zone 'Europe/Copenhagen','fixture-history-month-start' from m union all
select 'c1b10000-0000-4000-8000-000000000001'::uuid,'intro',-3000,v at time zone 'Europe/Copenhagen','fixture-history-negative' from m union all
select 'c1b10000-0000-4000-8000-000000000001'::uuid,'pro',25000,(v-interval '11 months') at time zone 'Europe/Copenhagen','fixture-history-earliest' from m union all
select 'c1b10000-0000-4000-8000-000000000001'::uuid,'pro',80000,(v-interval '11 months'-interval '1 second') at time zone 'Europe/Copenhagen','fixture-history-too-old' from m union all
select 'c1b10000-0000-4000-8000-000000000001'::uuid,'pro',90000,(v+interval '1 month') at time zone 'Europe/Copenhagen','fixture-history-future-month' from m union all
select 'c1b10000-0000-4000-8000-000000000002'::uuid,'basis',19900,v at time zone 'Europe/Copenhagen','fixture-history-test' from m;
set local role anon;
do $$begin
 begin perform * from public.kr_billing_history_v1('live'); raise exception 'anonymous receipt history'; exception when insufficient_privilege then null; end;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c1b00000-0000-4000-8000-000000000002',true);
do $$begin
 begin perform * from public.kr_billing_history_v1('live'); raise exception 'ordinary receipt history'; exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','c1b00000-0000-4000-8000-000000000001',true);
do $$declare m date:=date_trunc('month',now() at time zone 'Europe/Copenhagen')::date; begin
 if (select count(*) from public.kr_billing_history_v1('live'))<>48 then raise exception 'month/plan history grid'; end if;
 if (select count(distinct month_start) from public.kr_billing_history_v1('live'))<>12 then raise exception 'month history size'; end if;
 if not exists(select 1 from public.kr_billing_history_v1('live') where month_start=(m-interval '1 month')::date and plan_code='intro' and paid_ore=29900 and refunded_ore=5000 and net_ore=24900) then raise exception 'historical receipt attribution'; end if;
 if not exists(select 1 from public.kr_billing_history_v1('live') where month_start=m and plan_code='intro' and paid_ore=0 and refunded_ore=3000 and net_ore=-3000) then raise exception 'negative month'; end if;
 if not exists(select 1 from public.kr_billing_history_v1('live') where month_start=m and plan_code='pro' and net_ore=39900) then raise exception 'period boundary'; end if;
 if not exists(select 1 from public.kr_billing_history_v1('live') where month_start=(m-interval '11 months')::date and net_ore=25000 and plan_code='pro') then raise exception 'earliest month'; end if;
 if (select sum(net_ore) from public.kr_billing_history_v1('live'))<>86800 then raise exception 'live history total or range'; end if;
 if (select sum(net_ore) from public.kr_billing_history_v1('test'))<>19900 then raise exception 'test separation'; end if;
 if (select sum(net_ore) from public.kr_billing_history_v1('live') where month_start=m)<>(select received_month_ore from public.kr_billing_summary_v1('live')) then raise exception 'current summary inconsistency'; end if;
 begin perform * from public.kr_billing_history_v1('wrong'); raise exception 'invalid history mode'; exception when invalid_parameter_value then null; end;
end$$;
reset role;
update kr_private.billing_config set customer_mode=true where singleton;
set local role authenticated;
select set_config('request.jwt.claim.sub','c1b00000-0000-4000-8000-000000000001',true);
do $$begin
 begin perform * from public.kr_billing_history_v1('test'); raise exception 'test history after launch'; exception when insufficient_privilege then null; end;
 if (select sum(net_ore) from public.kr_billing_history_v1('live'))<>86800 then raise exception 'live history lost after launch'; end if;
end$$;
reset role;
select 'PASS: monthly receipt history, Copenhagen boundaries, plan snapshots, refunds, 12 month range, launch and role isolation' as result;
rollback;
