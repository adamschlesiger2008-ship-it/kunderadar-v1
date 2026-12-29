-- Isolated pilot: exact subscription/receipt accounting, no payment processor
-- integration and no live write endpoint. Simulated data never enters live totals.
begin;
create table kr_private.billing_config (
 singleton boolean primary key default true check(singleton),
 customer_mode boolean not null default false,
 processor_connected boolean not null default false
);
insert into kr_private.billing_config(singleton) values(true);
create table kr_private.billing_plans (
 code text primary key,
 name text not null,
 monthly_price_ore integer not null check(monthly_price_ore>0),
 launch_available boolean not null default false
);
insert into kr_private.billing_plans(code,name,monthly_price_ore,launch_available) values
 ('intro','Introduktion',29900,true),('basis','Basis',19900,false),('pro','Pro',39900,false),('business','Business',79900,false);
create table kr_private.billing_subscriptions (
 id uuid primary key default gen_random_uuid(),
 listing_id uuid not null,
 identity_version uuid not null,
 company_name text not null,
 cvr text not null check(cvr~'^[0-9]{8}$'),
 mode text not null check(mode in ('live','test')),
 plan_code text not null references kr_private.billing_plans(code),
 monthly_amount_ore integer not null check(monthly_amount_ore>0),
 status text not null check(status in ('active','past_due','canceled','incomplete')),
 paid_until timestamptz,
 started_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 provider_subscription_ref text,
 check((mode='test' and provider_subscription_ref is null) or (mode='live' and nullif(provider_subscription_ref,'') is not null)),
 unique(mode,listing_id,identity_version),
 unique(mode,provider_subscription_ref)
);
create table kr_private.billing_receipts (
 id uuid primary key default gen_random_uuid(),
 subscription_id uuid not null references kr_private.billing_subscriptions(id),
 plan_code text not null references kr_private.billing_plans(code),
 amount_ex_vat_ore bigint not null check(amount_ex_vat_ore<>0 and abs(amount_ex_vat_ore)<=1000000000),
 occurred_at timestamptz not null default now(),
 provider_event_ref text not null unique check(char_length(provider_event_ref) between 1 and 200)
);
create table kr_private.billing_test_actions (
 request_id uuid primary key,
 listing_id uuid not null,
 identity_version uuid not null,
 operator_id uuid references auth.users(id) on delete set null,
 action text not null check(action in ('start','renew','past_due','cancel')),
 plan_code text,
 result text not null,
 created_at timestamptz not null default now()
);
alter table kr_private.billing_config enable row level security;
alter table kr_private.billing_plans enable row level security;
alter table kr_private.billing_subscriptions enable row level security;
alter table kr_private.billing_receipts enable row level security;
alter table kr_private.billing_test_actions enable row level security;
revoke all on kr_private.billing_config,kr_private.billing_plans,kr_private.billing_subscriptions,
 kr_private.billing_receipts,kr_private.billing_test_actions from public,anon,authenticated;
create index kr_billing_receipts_month_idx on kr_private.billing_receipts(occurred_at,subscription_id);
create index kr_billing_receipts_subscription_idx on kr_private.billing_receipts(subscription_id);

-- Only business identity, never personal customer jobs or contact data.
-- Former identities are retained as billing history; they do not grant access.
create view kr_private.billing_overview with(security_invoker=true) as
with all_rows as (
 select m.mode,s.id as listing_id,s.identity_version,s.company_name,s.cvr,true as current_identity,
 b.id as subscription_id,b.plan_code,b.monthly_amount_ore,b.status,b.paid_until,
 s.approved and s.public_contact_consent and s.subscription_until>now() as trial_active
 from public.kr_service_listings s cross join (values('live'::text),('test'::text)) m(mode)
 left join kr_private.billing_subscriptions b on b.mode=m.mode and b.listing_id=s.id and b.identity_version=s.identity_version
 union all
 select b.mode,b.listing_id,b.identity_version,b.company_name,b.cvr,false,b.id,b.plan_code,b.monthly_amount_ore,b.status,b.paid_until,false
 from kr_private.billing_subscriptions b
 where not exists(select 1 from public.kr_service_listings s where s.id=b.listing_id and s.identity_version=b.identity_version)
)
select a.mode,a.listing_id,a.identity_version,a.company_name,a.cvr,a.current_identity,
 a.subscription_id,a.plan_code,p.name as plan_name,a.monthly_amount_ore,a.status as subscription_status,a.paid_until,
 case when a.status='active' and a.paid_until>now() and coalesce(r.has_paid,false) then 'paying'
      when a.status='past_due' then 'past_due'
      when coalesce(r.has_paid,false) then 'former'
      when a.status in ('active','incomplete') then 'unconfirmed'
      when a.trial_active then 'trial'
      else 'not_paying' end::text as billing_status,
 coalesce(r.has_paid,false) as has_paid
from all_rows a left join kr_private.billing_plans p on p.code=a.plan_code
left join lateral (select bool_or(amount_ex_vat_ore>0) as has_paid from kr_private.billing_receipts where subscription_id=a.subscription_id) r on true;
revoke all on kr_private.billing_overview from public,anon,authenticated;

create function kr_operator_api.billing_guard(p_mode text) returns void
language plpgsql stable security definer set search_path='' as $$
begin
 if not kr_operator_api.is_operator() then raise exception using errcode='42501',message='Operator access required'; end if;
 if p_mode is null or p_mode not in ('live','test') then raise exception using errcode='22023',message='Invalid billing mode'; end if;
 if p_mode='test' and not exists(select 1 from kr_private.billing_config where singleton and not customer_mode)
 then raise exception using errcode='42501',message='Test billing disabled in customer mode'; end if;
end $$;
create function kr_operator_api.billing_settings() returns table(customer_mode boolean,processor_connected boolean,test_enabled boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 perform kr_operator_api.billing_guard('live');
 return query select c.customer_mode,c.processor_connected,not c.customer_mode from kr_private.billing_config c where c.singleton;
end $$;
create function kr_operator_api.billing_summary(p_mode text) returns table(
 paying_count bigint,former_count bigint,past_due_count bigint,trial_count bigint,not_paying_count bigint,unconfirmed_count bigint,
 total_records bigint,mrr_ore bigint,received_month_ore bigint,month_start date)
language plpgsql stable security definer set search_path='' as $$
declare v_month timestamp:=date_trunc('month',now() at time zone 'Europe/Copenhagen');
begin
 perform kr_operator_api.billing_guard(p_mode);
 return query select count(*) filter(where o.billing_status='paying'),count(*) filter(where o.billing_status='former'),
 count(*) filter(where o.billing_status='past_due'),count(*) filter(where o.billing_status='trial'),
 count(*) filter(where o.billing_status='not_paying'),count(*) filter(where o.billing_status='unconfirmed'),count(*),
 coalesce(sum(o.monthly_amount_ore) filter(where o.billing_status='paying'),0)::bigint,
 (select coalesce(sum(r.amount_ex_vat_ore),0)::bigint from kr_private.billing_receipts r join kr_private.billing_subscriptions b on b.id=r.subscription_id
  where b.mode=p_mode and r.occurred_at>=v_month at time zone 'Europe/Copenhagen' and r.occurred_at<(v_month+interval '1 month') at time zone 'Europe/Copenhagen'),
 v_month::date
 from kr_private.billing_overview o where o.mode=p_mode;
end $$;
create function kr_operator_api.billing_plans(p_mode text) returns table(
 code text,name text,monthly_price_ore integer,launch_available boolean,paying_count bigint,former_count bigint,
 mrr_ore bigint,received_month_ore bigint)
language plpgsql stable security definer set search_path='' as $$
declare v_month timestamp:=date_trunc('month',now() at time zone 'Europe/Copenhagen');
begin
 perform kr_operator_api.billing_guard(p_mode);
 return query select p.code,p.name,p.monthly_price_ore,p.launch_available,
 coalesce(a.payers,0)::bigint,coalesce(a.former,0)::bigint,coalesce(a.mrr,0)::bigint,coalesce(r.received,0)::bigint
 from kr_private.billing_plans p
 left join lateral (select count(*) filter(where o.billing_status='paying') payers,count(*) filter(where o.billing_status='former') former,
 sum(o.monthly_amount_ore) filter(where o.billing_status='paying') mrr from kr_private.billing_overview o where o.mode=p_mode and o.plan_code=p.code) a on true
 left join lateral (select sum(x.amount_ex_vat_ore) received from kr_private.billing_receipts x join kr_private.billing_subscriptions b on b.id=x.subscription_id
 where b.mode=p_mode and x.plan_code=p.code and x.occurred_at>=v_month at time zone 'Europe/Copenhagen' and x.occurred_at<(v_month+interval '1 month') at time zone 'Europe/Copenhagen') r on true
 order by case p.code when 'intro' then 0 when 'basis' then 1 when 'pro' then 2 when 'business' then 3 else 4 end;
end $$;
create function kr_operator_api.billing_rows(p_mode text,p_status text,p_plan text,p_search text,p_offset integer)
returns table(listing_id uuid,identity_version uuid,company_name text,cvr text,current_identity boolean,subscription_id uuid,
 plan_code text,plan_name text,monthly_amount_ore integer,subscription_status text,paid_until timestamptz,
 billing_status text,has_paid boolean,total_filtered bigint)
language plpgsql stable security definer set search_path='' as $$
begin
 perform kr_operator_api.billing_guard(p_mode);
 if p_status is null or p_status not in ('all','paying','former','past_due','trial','not_paying','unconfirmed')
 or p_offset is null or p_offset<0 or p_offset>1000000 or char_length(coalesce(p_search,''))>160
 or (p_plan is not null and not exists(select 1 from kr_private.billing_plans where code=p_plan))
 then raise exception using errcode='22023',message='Invalid billing filter'; end if;
 return query select o.listing_id,o.identity_version,o.company_name,o.cvr,o.current_identity,o.subscription_id,o.plan_code,o.plan_name,
 o.monthly_amount_ore,o.subscription_status,o.paid_until,o.billing_status,o.has_paid,count(*) over()
 from kr_private.billing_overview o where o.mode=p_mode
 and (p_status='all' or o.billing_status=p_status) and (p_plan is null or o.plan_code=p_plan)
 and (coalesce(btrim(p_search),'')='' or strpos(lower(o.company_name),lower(btrim(p_search)))>0 or strpos(o.cvr,btrim(p_search))>0)
 order by case o.billing_status when 'paying' then 0 when 'past_due' then 1 when 'former' then 2 when 'trial' then 3 else 4 end,
 o.company_name,o.listing_id,o.identity_version limit 100 offset p_offset;
end $$;

-- Entire write surface is test-only. It never writes listing approval, trial,
-- live subscriptions, live receipts, or a payment provider.
create function kr_operator_api.billing_test_action(p_request_id uuid,p_listing_id uuid,p_identity_version uuid,p_action text,p_plan text)
returns text language plpgsql security definer set search_path='' as $$
declare v_listing public.kr_service_listings%rowtype;v_sub kr_private.billing_subscriptions%rowtype;
 v_old kr_private.billing_test_actions%rowtype;v_amount integer;v_result text;v_until timestamptz;
begin
 -- Serialize with the owner-controlled go-live switch and role deactivation.
 perform 1 from kr_private.billing_config c where c.singleton and not c.customer_mode for share;
 if not found then raise exception using errcode='42501',message='Test billing disabled in customer mode'; end if;
 perform 1 from kr_private.pilot_operators o where o.user_id=auth.uid() and o.enabled for share;
 if not found then raise exception using errcode='42501',message='Operator access required'; end if;
 if p_request_id is null or p_listing_id is null or p_identity_version is null or p_action is null
 or p_action not in ('start','renew','past_due','cancel') or (p_action='start' and p_plan is null) or (p_action<>'start' and p_plan is not null)
 then raise exception using errcode='22023',message='Invalid test action'; end if;
 select * into v_listing from public.kr_service_listings s where s.id=p_listing_id for update;
 if not found or v_listing.user_id=auth.uid() or v_listing.identity_version is distinct from p_identity_version
 then raise exception using errcode='42501',message='Listing not available for simulation'; end if;
 select * into v_old from kr_private.billing_test_actions where request_id=p_request_id;
 if found then
  if v_old.listing_id=p_listing_id and v_old.identity_version=p_identity_version and v_old.operator_id=auth.uid()
  and v_old.action=p_action and v_old.plan_code is not distinct from p_plan then return v_old.result; end if;
  raise exception using errcode='22023',message='Request ID cannot be reused';
 end if;
 select * into v_sub from kr_private.billing_subscriptions where mode='test' and listing_id=p_listing_id and identity_version=p_identity_version for update;
 if p_action='start' then
  select p.monthly_price_ore into v_amount from kr_private.billing_plans p where p.code=p_plan;
  if not found or (v_sub.id is not null and v_sub.status='active' and v_sub.paid_until>now())
  then raise exception using errcode='22023',message='Cancel or choose eligible test subscription'; end if;
  insert into kr_private.billing_subscriptions(listing_id,identity_version,company_name,cvr,mode,plan_code,monthly_amount_ore,status,paid_until)
  values(v_listing.id,v_listing.identity_version,v_listing.company_name,v_listing.cvr,'test',p_plan,v_amount,'active',now()+interval '1 month')
  on conflict(mode,listing_id,identity_version) do update set company_name=excluded.company_name,plan_code=excluded.plan_code,
   monthly_amount_ore=excluded.monthly_amount_ore,status='active',paid_until=excluded.paid_until,updated_at=now()
  returning * into v_sub;
  insert into kr_private.billing_receipts(subscription_id,plan_code,amount_ex_vat_ore,provider_event_ref)
  values(v_sub.id,v_sub.plan_code,v_sub.monthly_amount_ore,'test:'||p_request_id::text);
  v_result:='paying';
 elsif p_action='renew' then
  if v_sub.id is null or v_sub.status not in ('active','past_due') then raise exception using errcode='22023',message='No renewable test subscription'; end if;
  v_until:=greatest(now(),coalesce(v_sub.paid_until,now()))+interval '1 month';
  update kr_private.billing_subscriptions set status='active',paid_until=v_until,updated_at=now() where id=v_sub.id;
  insert into kr_private.billing_receipts(subscription_id,plan_code,amount_ex_vat_ore,provider_event_ref)
  values(v_sub.id,v_sub.plan_code,v_sub.monthly_amount_ore,'test:'||p_request_id::text);
  v_result:='paying';
 elsif p_action='past_due' then
  if v_sub.id is null or v_sub.status<>'active' then raise exception using errcode='22023',message='No active test subscription'; end if;
  update kr_private.billing_subscriptions set status='past_due',updated_at=now() where id=v_sub.id;
  v_result:='past_due';
 else
  if v_sub.id is null or v_sub.status not in ('active','past_due') then raise exception using errcode='22023',message='No active test subscription'; end if;
  update kr_private.billing_subscriptions set status='canceled',updated_at=now() where id=v_sub.id;
  v_result:='former';
 end if;
 insert into kr_private.billing_test_actions(request_id,listing_id,identity_version,operator_id,action,plan_code,result)
 values(p_request_id,p_listing_id,p_identity_version,auth.uid(),p_action,p_plan,v_result);
 return v_result;
end $$;
-- Public wrappers are invoker functions; checked definer implementations are
-- in the non-exposed schema. No client table grants or live write function.
revoke all on function kr_operator_api.billing_guard(text),kr_operator_api.billing_settings(),kr_operator_api.billing_summary(text),
 kr_operator_api.billing_plans(text),kr_operator_api.billing_rows(text,text,text,text,integer),
 kr_operator_api.billing_test_action(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function kr_operator_api.billing_settings(),kr_operator_api.billing_summary(text),kr_operator_api.billing_plans(text),
 kr_operator_api.billing_rows(text,text,text,text,integer),kr_operator_api.billing_test_action(uuid,uuid,uuid,text,text) to authenticated;
create function public.kr_billing_settings_v1() returns table(customer_mode boolean,processor_connected boolean,test_enabled boolean)
language sql stable security invoker set search_path='' as $$select * from kr_operator_api.billing_settings()$$;
create function public.kr_billing_summary_v1(p_mode text) returns table(
 paying_count bigint,former_count bigint,past_due_count bigint,trial_count bigint,not_paying_count bigint,unconfirmed_count bigint,
 total_records bigint,mrr_ore bigint,received_month_ore bigint,month_start date)
language sql stable security invoker set search_path='' as $$select * from kr_operator_api.billing_summary(p_mode)$$;
create function public.kr_billing_plans_v1(p_mode text) returns table(
 code text,name text,monthly_price_ore integer,launch_available boolean,paying_count bigint,former_count bigint,
 mrr_ore bigint,received_month_ore bigint)
language sql stable security invoker set search_path='' as $$select * from kr_operator_api.billing_plans(p_mode)$$;
create function public.kr_billing_rows_v1(p_mode text,p_status text,p_plan text,p_search text,p_offset integer)
returns table(listing_id uuid,identity_version uuid,company_name text,cvr text,current_identity boolean,subscription_id uuid,
 plan_code text,plan_name text,monthly_amount_ore integer,subscription_status text,paid_until timestamptz,
 billing_status text,has_paid boolean,total_filtered bigint)
language sql stable security invoker set search_path='' as $$select * from kr_operator_api.billing_rows(p_mode,p_status,p_plan,p_search,p_offset)$$;
create function public.kr_billing_test_action_v1(p_request_id uuid,p_listing_id uuid,p_identity_version uuid,p_action text,p_plan text)
returns text language sql security invoker set search_path='' as $$select kr_operator_api.billing_test_action(p_request_id,p_listing_id,p_identity_version,p_action,p_plan)$$;
revoke all on function public.kr_billing_settings_v1(),public.kr_billing_summary_v1(text),public.kr_billing_plans_v1(text),
 public.kr_billing_rows_v1(text,text,text,text,integer),public.kr_billing_test_action_v1(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.kr_billing_settings_v1(),public.kr_billing_summary_v1(text),public.kr_billing_plans_v1(text),
 public.kr_billing_rows_v1(text,text,text,text,integer),public.kr_billing_test_action_v1(uuid,uuid,uuid,text,text) to authenticated;
commit;
