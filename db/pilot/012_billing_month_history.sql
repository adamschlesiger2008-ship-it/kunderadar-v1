-- Read-only monthly payment ledger aggregates, not historical MRR estimates.
-- Retain the plan on each receipt and use Danish calendar-month boundaries.
begin;
create function kr_operator_api.billing_history(p_mode text)
returns table(month_start date,plan_code text,plan_name text,paid_ore bigint,refunded_ore bigint,net_ore bigint)
language plpgsql stable security definer set search_path='' as $$
declare v_current timestamp:=date_trunc('month',now() at time zone 'Europe/Copenhagen');
 v_start timestamp:=v_current-interval '11 months';
begin
 perform kr_operator_api.billing_guard(p_mode);
 return query
 with months as (select g::date as first_day from generate_series(v_start,v_current,interval '1 month') g),
 totals as (
  select date_trunc('month',r.occurred_at at time zone 'Europe/Copenhagen')::date as first_day,r.plan_code as code,
   coalesce(sum(r.amount_ex_vat_ore) filter(where r.amount_ex_vat_ore>0),0)::bigint as paid,
   coalesce(-sum(r.amount_ex_vat_ore) filter(where r.amount_ex_vat_ore<0),0)::bigint as refunded
  from kr_private.billing_receipts r join kr_private.billing_subscriptions s on s.id=r.subscription_id
  where s.mode=p_mode and r.occurred_at>=v_start at time zone 'Europe/Copenhagen'
    and r.occurred_at<(v_current+interval '1 month') at time zone 'Europe/Copenhagen'
  group by 1,2
 )
 select m.first_day,p.code,p.name,coalesce(t.paid,0)::bigint,coalesce(t.refunded,0)::bigint,
        (coalesce(t.paid,0)-coalesce(t.refunded,0))::bigint
 from months m cross join kr_private.billing_plans p
 left join totals t on t.first_day=m.first_day and t.code=p.code
 order by m.first_day desc,case p.code when 'intro' then 0 when 'basis' then 1 when 'pro' then 2 when 'business' then 3 else 4 end,p.code;
end $$;
revoke all on function kr_operator_api.billing_history(text) from public,anon,authenticated;
grant execute on function kr_operator_api.billing_history(text) to authenticated;
create function public.kr_billing_history_v1(p_mode text)
returns table(month_start date,plan_code text,plan_name text,paid_ore bigint,refunded_ore bigint,net_ore bigint)
language sql stable security invoker set search_path='' as $$select * from kr_operator_api.billing_history(p_mode)$$;
revoke all on function public.kr_billing_history_v1(text) from public,anon,authenticated;
grant execute on function public.kr_billing_history_v1(text) to authenticated;
commit;
