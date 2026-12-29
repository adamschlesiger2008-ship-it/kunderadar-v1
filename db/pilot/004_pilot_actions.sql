-- Pilot API projections: only authenticated callers, RLS remains authoritative.
begin;

create function public.kr_my_jobs_v1()
returns table(id uuid,title text,description text,city text,industry text,status text,created_at timestamptz)
language sql stable security invoker set search_path='' as $$
  select j.id,j.title,j.description,j.city,j.industry,j.status,j.created_at
  from public.kr_jobs j where j.customer_id=(select auth.uid())
  order by j.created_at desc,j.id limit 100;
$$;
create function public.kr_close_job_v1(p_job_id uuid) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
  update public.kr_jobs set status='closed',share_phone_with_verified_companies=false
  where id=p_job_id and customer_id=(select auth.uid()) and status in ('draft','published');
  if found then return true; end if;
  return exists(select 1 from public.kr_jobs where id=p_job_id and customer_id=(select auth.uid()) and status='closed');
end $$;
create function public.kr_relevant_jobs_v1()
returns table(id uuid,title text,description text,city text,industry text,created_at timestamptz)
language sql stable security invoker set search_path='' as $$
  select j.id,j.title,j.description,j.city,j.industry,j.created_at
  from public.kr_jobs j
  where j.status='published' and j.share_phone_with_verified_companies
    and exists (
      select 1 from public.kr_service_listings s join public.kr_profiles p on p.user_id=s.user_id
      where s.user_id=(select auth.uid()) and p.account_type='company' and s.approved
        and s.public_contact_consent and s.subscription_until>now()
        and (case when s.industry='Automekaniker' then 'Mekaniker' else s.industry end)
          =(case when j.industry='Automekaniker' then 'Mekaniker' else j.industry end)
    )
  order by j.created_at desc,j.id limit 100;
$$;
create function public.kr_job_contact_v1(p_job_id uuid)
returns table(phone text,email text)
language sql stable security invoker set search_path='' as $$
  select c.phone,c.email from public.kr_job_contacts c
  join public.kr_jobs j on j.id=c.job_id
  where j.id=p_job_id and j.status='published' and j.share_phone_with_verified_companies
    and exists (
      select 1 from public.kr_service_listings s join public.kr_profiles p on p.user_id=s.user_id
      where s.user_id=(select auth.uid()) and p.account_type='company' and s.approved
        and s.public_contact_consent and s.subscription_until>now()
        and (case when s.industry='Automekaniker' then 'Mekaniker' else s.industry end)
          =(case when j.industry='Automekaniker' then 'Mekaniker' else j.industry end)
    );
$$;
revoke all on function public.kr_my_jobs_v1(),public.kr_close_job_v1(uuid),
  public.kr_relevant_jobs_v1(),public.kr_job_contact_v1(uuid) from public,anon,authenticated;
grant execute on function public.kr_my_jobs_v1(),public.kr_close_job_v1(uuid),
  public.kr_relevant_jobs_v1(),public.kr_job_contact_v1(uuid) to authenticated;
commit;
