-- ONLY a fresh, isolated KundeRadar Pilot Supabase project.
-- No data copied from production. Roles/auth.uid/auth.users are supplied by Supabase.
begin;
create schema if not exists kr_private;
revoke all on schema kr_private from public, anon, authenticated;

-- Tight, explicit surface: no default API table or function privileges.
create table public.kr_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  account_type text not null check (account_type in ('person','company')),
  display_name text not null check (char_length(btrim(display_name)) between 2 and 160),
  created_at timestamptz not null default now()
);
create table public.kr_service_listings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique not null references auth.users(id) on delete cascade,
  company_name text not null check (char_length(btrim(company_name)) between 2 and 160),
  cvr text not null check (cvr ~ '^[0-9]{8}$'),
  industry text not null check (industry in ('Tømrer','VVS','Mekaniker','Automekaniker','Elektriker','Maler','Entreprenør','Ejendomsservice','Flytning','Gartner','Gulvlægger','IT og teknik','Murer','Rengøring','Tagdækker','Transport','Andet')),
  work_type text not null check (char_length(btrim(work_type)) between 2 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  city text not null check (char_length(btrim(city)) between 2 and 120),
  region text not null check (region in ('Hovedstaden','Sjælland','Syddanmark','Midtjylland','Nordjylland','Hele Danmark')),
  contact_email text not null check (char_length(contact_email) <= 254 and contact_email ~ '^[^[:space:]@<>]+@[^[:space:]@<>]+[.][^[:space:]@<>]+$'),
  phone text not null check (phone ~ '^[+0-9 ()-]{5,30}$' and char_length(regexp_replace(phone,'[^0-9]','','g')) between 5 and 17),
  website text not null default '' check (char_length(website) <= 300 and (website='' or website ~ '^https://[^[:space:]<>]+$')),
  public_contact_consent boolean not null default false,
  approved boolean not null default false,
  subscription_until timestamptz,
  created_at timestamptz not null default now(),
  check (not approved or public_contact_consent)
);
create table public.kr_jobs (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 5 and 160),
  description text not null check (char_length(btrim(description)) between 10 and 2000),
  city text not null check (char_length(btrim(city)) between 1 and 120),
  industry text not null check (industry in ('Tømrer','VVS','Mekaniker','Automekaniker','Elektriker','Maler','Entreprenør','Ejendomsservice','Flytning','Gartner','Gulvlægger','IT og teknik','Murer','Rengøring','Tagdækker','Transport','Andet')),
  work_type text not null default '' check (char_length(work_type)<=160),
  status text not null default 'draft' check (status in ('draft','published','closed')),
  share_phone_with_verified_companies boolean not null default false,
  created_at timestamptz not null default now(),
  check (status <> 'published' or share_phone_with_verified_companies)
);
create table public.kr_job_contacts (
  job_id uuid primary key references public.kr_jobs(id) on delete cascade,
  phone text not null check (phone ~ '^[+0-9 ()-]{5,30}$' and char_length(regexp_replace(phone,'[^0-9]','','g')) between 5 and 17),
  email text check (email is null or (char_length(email)<=254 and email ~ '^[^[:space:]@<>]+@[^[:space:]@<>]+[.][^[:space:]@<>]+$')),
  updated_at timestamptz not null default now()
);
create table kr_private.trial_history (
  cvr text primary key check (cvr ~ '^[0-9]{8}$'),
  listing_id uuid not null,
  started_at timestamptz not null default now()
);
alter table public.kr_profiles enable row level security;
alter table public.kr_service_listings enable row level security;
alter table public.kr_jobs enable row level security;
alter table public.kr_job_contacts enable row level security;
alter table kr_private.trial_history enable row level security;
revoke all on public.kr_profiles,public.kr_service_listings,public.kr_jobs,public.kr_job_contacts from public, anon, authenticated;
revoke all on kr_private.trial_history from public, anon, authenticated;

grant select on public.kr_profiles to authenticated;
grant insert(user_id,account_type,display_name) on public.kr_profiles to authenticated;
grant update(display_name) on public.kr_profiles to authenticated;
create policy pilot_profile_read on public.kr_profiles for select to authenticated using (user_id=(select auth.uid()));
create policy pilot_profile_insert on public.kr_profiles for insert to authenticated with check (user_id=(select auth.uid()));
create policy pilot_profile_edit on public.kr_profiles for update to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));

-- Public directory is read anonymously via explicit safe columns. An authenticated
-- caller has only its own base row, so cannot read another firm's owner identifier.
grant select on public.kr_service_listings to authenticated;
grant select(id,company_name,industry,work_type,description,city,region,contact_email,phone,website,approved,subscription_until,created_at)
  on public.kr_service_listings to anon;
grant insert(user_id,company_name,cvr,industry,work_type,description,city,region,contact_email,phone,website,public_contact_consent)
  on public.kr_service_listings to authenticated;
grant update(company_name,cvr,industry,work_type,description,city,region,contact_email,phone,website,public_contact_consent)
  on public.kr_service_listings to authenticated;
create policy pilot_listing_owner on public.kr_service_listings for select to authenticated using (user_id=(select auth.uid()));
create policy pilot_listing_directory on public.kr_service_listings for select to anon
  using (approved and public_contact_consent and subscription_until>now());
create policy pilot_listing_insert on public.kr_service_listings for insert to authenticated with check (
  user_id=(select auth.uid()) and public_contact_consent and not approved and subscription_until is null
  and exists(select 1 from public.kr_profiles p where p.user_id=(select auth.uid()) and p.account_type='company')
);
create policy pilot_listing_edit on public.kr_service_listings for update to authenticated
  using (user_id=(select auth.uid()) and exists(select 1 from public.kr_profiles p where p.user_id=(select auth.uid()) and p.account_type='company'))
  with check (user_id=(select auth.uid()) and exists(select 1 from public.kr_profiles p where p.user_id=(select auth.uid()) and p.account_type='company'));

-- A business must be manually verified and approved. Once per CVR trial.
-- The private trigger is deliberately not callable as an API endpoint.
create function kr_private.start_listing_trial() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_started timestamptz;
begin
  if not new.public_contact_consent or new.cvr is distinct from old.cvr or new.company_name is distinct from old.company_name then
    new.approved:=false; new.subscription_until:=null; return new;
  end if;
  if new.approved and not old.approved then
    insert into kr_private.trial_history(cvr,listing_id) values(new.cvr,new.id) on conflict(cvr) do nothing;
    select started_at into v_started from kr_private.trial_history where cvr=new.cvr and listing_id=new.id;
    new.subscription_until:=case when v_started is null then null else v_started+interval '336 hours' end;
  end if;
  return new;
end $$;
revoke all on function kr_private.start_listing_trial() from public,anon,authenticated;
create trigger kr_start_listing_trial before update on public.kr_service_listings
  for each row execute function kr_private.start_listing_trial();

-- Match only an approved firm with active access and the same branch. The
-- consent decision is explicit; never store the customer's precise address.
grant select(id,customer_id,title,description,city,industry,work_type,status,share_phone_with_verified_companies,created_at)
  on public.kr_jobs to authenticated;
grant insert(id,customer_id,title,description,city,industry,work_type,status,share_phone_with_verified_companies)
  on public.kr_jobs to authenticated;
grant update(status,share_phone_with_verified_companies) on public.kr_jobs to authenticated;
grant select(job_id,phone,email,updated_at), insert(job_id,phone,email) on public.kr_job_contacts to authenticated;
create policy pilot_job_read on public.kr_jobs for select to authenticated using (
  customer_id=(select auth.uid()) or (
    status='published' and share_phone_with_verified_companies
    and exists(select 1 from public.kr_service_listings s join public.kr_profiles p on p.user_id=s.user_id
      where s.user_id=(select auth.uid()) and p.account_type='company' and s.approved and s.public_contact_consent
      and s.subscription_until>now()
      and (case when s.industry='Automekaniker' then 'Mekaniker' else s.industry end)
        =(case when kr_jobs.industry='Automekaniker' then 'Mekaniker' else kr_jobs.industry end)
    )
  )
);
create policy pilot_job_insert on public.kr_jobs for insert to authenticated with check (
  customer_id=(select auth.uid()) and status='draft'
  and exists(select 1 from public.kr_profiles p where p.user_id=(select auth.uid()) and p.account_type='person')
);
create policy pilot_job_update on public.kr_jobs for update to authenticated using (customer_id=(select auth.uid()) and status in ('draft','published'))
  with check (customer_id=(select auth.uid()) and status in ('published','closed'));
-- Never expose a half-written job; publishing requires the contact row.
create function kr_private.require_job_contact() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if new.status='published' and not exists(select 1 from public.kr_job_contacts c where c.job_id=new.id) then
    raise exception using errcode='23514',message='A published job requires contact details';
  end if;
  if old.status='closed' and new.status<>'closed' then
    raise exception using errcode='23514',message='A closed job cannot be reopened';
  end if;
  return new;
end $$;
revoke all on function kr_private.require_job_contact() from public,anon,authenticated;
create trigger kr_require_job_contact before update on public.kr_jobs
  for each row execute function kr_private.require_job_contact();
create policy pilot_contacts_insert on public.kr_job_contacts for insert to authenticated with check (
  exists(select 1 from public.kr_jobs j where j.id=job_id and j.customer_id=(select auth.uid()) and j.status='draft')
);
create policy pilot_contacts_read on public.kr_job_contacts for select to authenticated using (
  exists(select 1 from public.kr_jobs j where j.id=job_id
    and (j.customer_id=(select auth.uid()) or (j.status='published' and j.share_phone_with_verified_companies)))
);
create index kr_jobs_owner_idx on public.kr_jobs(customer_id,created_at desc);
create index kr_jobs_active_branch_idx on public.kr_jobs(industry,created_at desc) where status='published' and share_phone_with_verified_companies;
commit;
