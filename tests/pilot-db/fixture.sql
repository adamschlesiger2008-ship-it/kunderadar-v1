-- Synthetic disposable Postgres fixture. Never point this suite at Supabase/live.
-- Recreates only the columns, grants and RLS rules relevant to job publication.
create role anon nologin;
create role authenticated nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

create table public.kr_profiles (
  user_id uuid primary key,
  account_type text not null check (account_type in ('person','company'))
);
create table public.kr_service_listings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique not null references public.kr_profiles,
  approved boolean not null default false,
  subscription_until timestamptz,
  company_name text not null default 'Fictional company',
  industry text not null default 'Tømrer',
  work_type text not null default 'Synthetic work',
  description text not null default '',
  city text not null default 'Testby',
  region text not null default 'Testregion',
  contact_email text not null default 'pilot@example.invalid',
  phone text not null default '11111111',
  website text not null default '',
  cvr text not null default '00000000',
  created_at timestamptz not null default now()
);
create table public.kr_jobs (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.kr_profiles,
  title text not null,
  description text not null default '',
  city text not null default '',
  industry text not null default '',
  work_type text not null default '',
  status text not null default 'draft' check (status in ('draft','published','closed')),
  share_phone_with_verified_companies boolean not null default false,
  created_at timestamptz not null default now(),
  address text not null default ''
);
create table public.kr_job_contacts (
  job_id uuid primary key references public.kr_jobs on delete cascade,
  phone text not null,
  email text,
  updated_at timestamptz not null default now()
);
alter table public.kr_profiles enable row level security;
alter table public.kr_service_listings enable row level security;
alter table public.kr_jobs enable row level security;
alter table public.kr_job_contacts enable row level security;

grant usage on schema public to anon, authenticated;
grant select on public.kr_profiles to authenticated;
grant select on public.kr_service_listings to authenticated, anon;
grant update(company_name,industry,work_type,description,city,region,contact_email,phone,website,cvr)
  on public.kr_service_listings to authenticated;
grant insert(user_id,company_name,industry,work_type,description,city,region,contact_email,phone,website,cvr)
  on public.kr_service_listings to authenticated;
grant select(id,customer_id,title,description,city,industry,status,
             share_phone_with_verified_companies,created_at,work_type)
  on public.kr_jobs to authenticated;
grant insert,update,delete on public.kr_jobs to authenticated;
grant select,insert,update,delete on public.kr_job_contacts to authenticated;

create policy profile_read_own on public.kr_profiles for select to authenticated
  using (user_id = auth.uid());
create policy listing_owner_read on public.kr_service_listings for select to authenticated
  using (user_id = auth.uid());
create policy listing_owner_update on public.kr_service_listings for update to authenticated
  using (user_id=auth.uid()) with check (user_id=auth.uid());
create policy listing_public_active on public.kr_service_listings for select to anon,authenticated
  using (approved and subscription_until > now());

create policy jobs_insert_own on public.kr_jobs for insert to authenticated
  with check (customer_id = auth.uid()
    and exists(select 1 from public.kr_profiles p where p.user_id=auth.uid() and p.account_type='person')
    and (status <> 'published' or share_phone_with_verified_companies));
create policy jobs_update_own on public.kr_jobs for update to authenticated
  using (customer_id = auth.uid())
  with check (customer_id = auth.uid() and (status <> 'published' or share_phone_with_verified_companies));
create policy jobs_read on public.kr_jobs for select to authenticated
  using (customer_id = auth.uid() or (status='published' and exists(
    select 1 from public.kr_service_listings s join public.kr_profiles p on p.user_id=s.user_id
    where s.user_id=auth.uid() and p.account_type='company' and s.approved and s.subscription_until>now()
  )));
create policy contacts_owner_insert on public.kr_job_contacts for insert to authenticated
  with check (exists(select 1 from public.kr_jobs j where j.id=job_id and j.customer_id=auth.uid()));
create policy contacts_owner_read on public.kr_job_contacts for select to authenticated
  using (exists(select 1 from public.kr_jobs j where j.id=job_id and j.customer_id=auth.uid()));
create policy contacts_accepted_company on public.kr_job_contacts for select to authenticated
  using (exists(select 1 from public.kr_service_listings s join public.kr_profiles p on p.user_id=s.user_id
    where s.user_id=auth.uid() and p.account_type='company' and s.approved and s.subscription_until>now())
    and exists(select 1 from public.kr_jobs j where j.id=job_id and j.status='published' and j.share_phone_with_verified_companies));

insert into public.kr_profiles(user_id,account_type) values
 ('10000000-0000-4000-8000-000000000001','person'),
 ('10000000-0000-4000-8000-000000000002','person'),
 ('10000000-0000-4000-8000-000000000003','company'),
 ('10000000-0000-4000-8000-000000000004','company'),
 ('10000000-0000-4000-8000-000000000005','company');
insert into public.kr_service_listings(user_id,approved,subscription_until) values
 ('10000000-0000-4000-8000-000000000003',true,now()+interval '30 days'),
 ('10000000-0000-4000-8000-000000000004',false,now()+interval '30 days'),
 ('10000000-0000-4000-8000-000000000005',true,now()-interval '1 day');
-- A deterministic artificial failure to prove the job write rolls back with contact failure.
alter table public.kr_job_contacts add constraint fixture_fail_contact check (phone <> '00000000');
