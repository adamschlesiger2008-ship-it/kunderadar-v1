-- ONLY the isolated pilot project. No production tender import in this migration.
begin;

-- User-directed deletion: a customer may delete only their own already closed
-- job; its separate contact row cascades. No automatic retention decisions.
grant delete on public.kr_jobs to authenticated;
create policy pilot_job_delete_closed on public.kr_jobs for delete to authenticated
  using (customer_id=(select auth.uid()) and status='closed');
create function public.kr_delete_closed_job_v1(p_job_id uuid) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
  delete from public.kr_jobs
  where id=p_job_id and customer_id=(select auth.uid()) and status='closed';
  return found;
end $$;
revoke all on function public.kr_delete_closed_job_v1(uuid) from public,anon,authenticated;
grant execute on function public.kr_delete_closed_job_v1(uuid) to authenticated;

-- Curated tender projection: pending imports are never visible to subscribers.
-- Only an operator may insert/review data. Source links must be official TED.
create table public.kr_tender_opportunities (
  id uuid primary key default gen_random_uuid(),
  source_reference text unique not null check (char_length(btrim(source_reference)) between 2 and 100),
  title text not null check (char_length(btrim(title)) between 2 and 300),
  description text not null default '' check (char_length(description)<=3000),
  authority text not null check (char_length(btrim(authority)) between 2 and 200),
  geography text not null check (char_length(btrim(geography)) between 2 and 160),
  branches text[] not null check (
    cardinality(branches) between 1 and 17 and array_position(branches,null) is null
    and branches <@ array['Tømrer','VVS','Mekaniker','Automekaniker','Elektriker','Maler','Entreprenør','Ejendomsservice','Flytning','Gartner','Gulvlægger','IT og teknik','Murer','Rengøring','Tagdækker','Transport','Andet']::text[]
  ),
  deadline timestamptz not null,
  source_url text not null check (char_length(source_url)<=400 and source_url ~ '^https://ted[.]europa[.]eu/[^[:space:]<>]*$'),
  fetched_at timestamptz not null,
  review_status text not null default 'pending' check (review_status in ('pending','published','rejected')),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  check (review_status<>'published' or reviewed_at is not null)
);
alter table public.kr_tender_opportunities enable row level security;
revoke all on public.kr_tender_opportunities from public,anon,authenticated;
grant select on public.kr_tender_opportunities to authenticated;
create policy pilot_tender_active_company on public.kr_tender_opportunities for select to authenticated using (
  review_status='published' and reviewed_at is not null and deadline>now()
  and exists(
    select 1 from public.kr_service_listings s join public.kr_profiles p on p.user_id=s.user_id
    where s.user_id=(select auth.uid()) and p.account_type='company' and s.approved
      and s.public_contact_consent and s.subscription_until>now()
      and ((case when s.industry='Automekaniker' then 'Mekaniker' else s.industry end)=any(kr_tender_opportunities.branches)
        or (s.industry in ('Mekaniker','Automekaniker') and 'Automekaniker'=any(kr_tender_opportunities.branches)))
  )
);
create index kr_tender_published_deadline_idx on public.kr_tender_opportunities(deadline,id) where review_status='published';
create index kr_tender_branches_idx on public.kr_tender_opportunities using gin(branches);

create function public.kr_relevant_tenders_v1()
returns table(id uuid,source_reference text,title text,description text,authority text,geography text,deadline timestamptz,source_url text)
language sql stable security invoker set search_path='' as $$
  select t.id,t.source_reference,t.title,t.description,t.authority,t.geography,t.deadline,t.source_url
  from public.kr_tender_opportunities t
  where t.review_status='published' and t.reviewed_at is not null and t.deadline>now()
  order by t.deadline asc,t.id limit 100;
$$;
revoke all on function public.kr_relevant_tenders_v1() from public,anon,authenticated;
grant execute on function public.kr_relevant_tenders_v1() to authenticated;
commit;
