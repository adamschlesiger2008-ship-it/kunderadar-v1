-- PROPOSED ONLY: authenticated read-only dashboard, no new data collection.
-- Existing row-level security is authoritative for company and job visibility.
begin;
create or replace function public.kr_company_dashboard_v1()
returns table (
  listing_id uuid,
  company_name text,
  approved boolean,
  access_until timestamptz,
  active boolean,
  relevant_jobs bigint
)
language sql
stable
security invoker
set search_path = ''
as $function$
  select s.id, s.company_name, coalesce(s.approved,false), s.subscription_until,
    coalesce(s.approved and s.subscription_until > now(),false),
    case when s.approved and s.subscription_until > now() then (
      select count(*) from public.kr_jobs j
      where j.status='published' and j.share_phone_with_verified_companies
        and (case when j.industry='Automekaniker' then 'Mekaniker' else j.industry end)
          = (case when s.industry='Automekaniker' then 'Mekaniker' else s.industry end)
    ) else 0::bigint end
  from public.kr_profiles p left join public.kr_service_listings s on s.user_id=p.user_id
  where p.user_id=auth.uid() and p.account_type='company';
$function$;
revoke all on function public.kr_company_dashboard_v1() from public, anon, authenticated;
grant execute on function public.kr_company_dashboard_v1() to authenticated;
commit;
