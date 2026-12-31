-- Non-binding price estimates for private customer jobs and direct inquiries.
-- No payment, contracts, contact copying or subscription changes.
begin;
create schema kr_quote_api;
revoke all on schema kr_quote_api from public,anon,authenticated;
grant usage on schema kr_quote_api to authenticated;

create table kr_private.company_quotes (
 id uuid primary key default gen_random_uuid(),
 listing_id uuid not null references public.kr_service_listings(id) on delete cascade,
 identity_version uuid not null,
 job_id uuid references public.kr_jobs(id) on delete cascade,
 inquiry_id uuid references public.kr_direct_inquiries(id) on delete cascade,
 price_dkk integer not null check(price_dkk between 1 and 10000000),
 note text not null check(char_length(note)<=800),
 version uuid not null default gen_random_uuid(),
 interested boolean not null default false,
 updated_at timestamptz not null default now(),
 check((job_id is not null) <> (inquiry_id is not null)),
 unique(listing_id,identity_version,job_id),
 unique(listing_id,identity_version,inquiry_id)
);
alter table kr_private.company_quotes enable row level security;
revoke all on kr_private.company_quotes from public,anon,authenticated;
create index company_quotes_job_idx on kr_private.company_quotes(job_id) where job_id is not null;
create index company_quotes_inquiry_idx on kr_private.company_quotes(inquiry_id) where inquiry_id is not null;
create unique index company_quotes_one_job_interest on kr_private.company_quotes(job_id) where interested and job_id is not null;
create unique index company_quotes_one_inquiry_interest on kr_private.company_quotes(inquiry_id) where interested and inquiry_id is not null;

-- Internal view only; never grant client access. Every API read rechecks
-- customer ownership or company ownership, current identity and eligibility.
create view kr_private.visible_company_quotes with (security_invoker=true) as
 select q.id as quote_id,q.version,case when q.job_id is not null then 'job' else 'inquiry' end as kind,
 coalesce(q.job_id,q.inquiry_id) as source_id,s.company_name,s.user_id as company_user_id,
 coalesce(j.customer_id,i.customer_id) as customer_id,q.price_dkk,q.note,q.interested,q.updated_at
 from kr_private.company_quotes q
 join public.kr_service_listings s on s.id=q.listing_id and s.identity_version=q.identity_version
 join public.kr_profiles p on p.user_id=s.user_id and p.account_type='company'
 left join public.kr_jobs j on j.id=q.job_id and j.status='published' and j.share_phone_with_verified_companies
 and (case when j.industry='Automekaniker' then 'Mekaniker' else j.industry end)
     =(case when s.industry='Automekaniker' then 'Mekaniker' else s.industry end)
 left join public.kr_direct_inquiries i on i.id=q.inquiry_id and i.status='open' and i.share_contact
 and i.listing_id=s.id and i.recipient_identity_version=s.identity_version
 where s.approved and s.public_contact_consent and s.subscription_until>now()
 and (j.id is not null or i.id is not null);
revoke all on kr_private.visible_company_quotes from public,anon,authenticated;

create function kr_quote_api.read_quotes(p_customer boolean)
returns table(quote_id uuid,version uuid,kind text,source_id uuid,company_name text,price_dkk integer,note text,interested boolean,updated_at timestamptz)
language sql stable security definer set search_path='' as $$
 select v.quote_id,v.version,v.kind,v.source_id,v.company_name,v.price_dkk,v.note,v.interested,v.updated_at
 from kr_private.visible_company_quotes v
 join public.kr_profiles p on p.user_id=auth.uid()
 where (p_customer and p.account_type='person' and v.customer_id=auth.uid())
 or (not p_customer and p.account_type='company' and v.company_user_id=auth.uid())
 order by v.updated_at desc,v.quote_id limit 200;
$$;

-- Save/withdraw lock listing and source; no client-supplied listing or owner.
-- Version checks prevent overwriting a proposal from another browser tab.
create function kr_quote_api.save_quote(p_kind text,p_source_id uuid,p_price_dkk integer,p_note text,p_version uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare s public.kr_service_listings%rowtype; q kr_private.company_quotes%rowtype; result uuid;
begin
 if p_kind is null or p_kind not in ('job','inquiry') or p_source_id is null
 or p_price_dkk is null or p_price_dkk not between 1 and 10000000 or p_note is null or char_length(p_note)>800 then
  raise exception using errcode='22023',message='Invalid estimate';
 end if;
 select a.* into s from public.kr_service_listings a join public.kr_profiles p on p.user_id=a.user_id
 where a.user_id=auth.uid() and p.account_type='company' and a.approved and a.public_contact_consent and a.subscription_until>now()
 for share of a;
 if not found then raise exception using errcode='42501',message='Active company required'; end if;
 -- All mutations of a source take the source lock first (after the company
 -- listing lock where needed). Serializes selection vs quote revisions.
 if p_kind='job' then
  perform 1 from public.kr_jobs j where j.id=p_source_id and j.status='published' and j.share_phone_with_verified_companies
   and (case when j.industry='Automekaniker' then 'Mekaniker' else j.industry end)
      =(case when s.industry='Automekaniker' then 'Mekaniker' else s.industry end) for update;
 else
  perform 1 from public.kr_direct_inquiries i where i.id=p_source_id and i.listing_id=s.id and i.recipient_identity_version=s.identity_version
   and i.status='open' and i.share_contact for update;
 end if;
 if not found then raise exception using errcode='42501',message='Lead not available'; end if;
 select w.* into q from kr_private.company_quotes w where w.listing_id=s.id and w.identity_version=s.identity_version
 and (case when p_kind='job' then w.job_id else w.inquiry_id end)=p_source_id for update;
 if found then
  if q.price_dkk=p_price_dkk and q.note=btrim(p_note) then return q.version; end if;
  if q.version is distinct from p_version then raise exception using errcode='40001',message='Estimate changed; refresh'; end if;
  update kr_private.company_quotes set price_dkk=p_price_dkk,note=btrim(p_note),version=gen_random_uuid(),interested=false,updated_at=now()
  where id=q.id returning version into result;
 else
  if p_version is not null then raise exception using errcode='40001',message='Estimate changed; refresh'; end if;
  insert into kr_private.company_quotes(listing_id,identity_version,job_id,inquiry_id,price_dkk,note)
  values(s.id,s.identity_version,case when p_kind='job' then p_source_id end,case when p_kind='inquiry' then p_source_id end,p_price_dkk,btrim(p_note))
  returning version into result;
 end if;
 return result;
end $$;

create function kr_quote_api.withdraw_quote(p_quote_id uuid,p_version uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare q kr_private.company_quotes%rowtype;
begin
 select w.* into q from kr_private.company_quotes w join public.kr_service_listings s on s.id=w.listing_id and s.identity_version=w.identity_version
 join public.kr_profiles p on p.user_id=s.user_id and p.account_type='company'
 where w.id=p_quote_id and s.user_id=auth.uid() for share of s;
 if not found then raise exception using errcode='42501',message='Estimate not available'; end if;
 if q.job_id is not null then perform 1 from public.kr_jobs where id=q.job_id for update;
 else perform 1 from public.kr_direct_inquiries where id=q.inquiry_id for update; end if;
 -- Withdrawal remains possible after access expires or task closes.
 delete from kr_private.company_quotes where id=q.id and version=p_version;
 if not found then raise exception using errcode='40001',message='Estimate changed; refresh'; end if;
 return true;
end $$;

create function kr_quote_api.choose_quote(p_quote_id uuid,p_version uuid,p_interested boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare q kr_private.company_quotes%rowtype;
begin
 if p_interested is null or not exists(select 1 from public.kr_profiles where user_id=auth.uid() and account_type='person') then
  raise exception using errcode='42501',message='Private customer required'; end if;
 select * into q from kr_private.company_quotes where id=p_quote_id;
 if not found then raise exception using errcode='42501',message='Estimate not available'; end if;
 if q.job_id is not null then
  perform 1 from public.kr_jobs where id=q.job_id and customer_id=auth.uid() and status='published' for update;
 else
  perform 1 from public.kr_direct_inquiries where id=q.inquiry_id and customer_id=auth.uid() and status='open' for update;
 end if;
 if not found then raise exception using errcode='42501',message='Estimate not available'; end if;
 if not exists(select 1 from kr_private.visible_company_quotes v where v.quote_id=p_quote_id and v.customer_id=auth.uid() and v.version=p_version) then
  raise exception using errcode='40001',message='Estimate changed or unavailable; refresh'; end if;
 if p_interested then
  update kr_private.company_quotes set interested=false where interested and id<>q.id
  and ((q.job_id is not null and job_id=q.job_id) or (q.inquiry_id is not null and inquiry_id=q.inquiry_id));
 end if;
 update kr_private.company_quotes set interested=p_interested where id=p_quote_id and version=p_version;
 if not found then raise exception using errcode='40001',message='Estimate changed; refresh'; end if;
 return true;
end $$;

revoke all on function kr_quote_api.read_quotes(boolean),kr_quote_api.save_quote(text,uuid,integer,text,uuid),kr_quote_api.withdraw_quote(uuid,uuid),kr_quote_api.choose_quote(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function kr_quote_api.read_quotes(boolean),kr_quote_api.save_quote(text,uuid,integer,text,uuid),kr_quote_api.withdraw_quote(uuid,uuid),kr_quote_api.choose_quote(uuid,uuid,boolean) to authenticated;
create function public.kr_customer_quotes_v1()
returns table(quote_id uuid,version uuid,kind text,source_id uuid,company_name text,price_dkk integer,note text,interested boolean,updated_at timestamptz)
language sql stable security invoker set search_path='' as $$select * from kr_quote_api.read_quotes(true)$$;
create function public.kr_company_quotes_v1()
returns table(quote_id uuid,version uuid,kind text,source_id uuid,company_name text,price_dkk integer,note text,interested boolean,updated_at timestamptz)
language sql stable security invoker set search_path='' as $$select * from kr_quote_api.read_quotes(false)$$;
create function public.kr_company_save_quote_v1(p_kind text,p_source_id uuid,p_price_dkk integer,p_note text,p_version uuid)
returns uuid language sql security invoker set search_path='' as $$select kr_quote_api.save_quote(p_kind,p_source_id,p_price_dkk,p_note,p_version)$$;
create function public.kr_company_withdraw_quote_v1(p_quote_id uuid,p_version uuid)
returns boolean language sql security invoker set search_path='' as $$select kr_quote_api.withdraw_quote(p_quote_id,p_version)$$;
create function public.kr_customer_choose_quote_v1(p_quote_id uuid,p_version uuid,p_interested boolean)
returns boolean language sql security invoker set search_path='' as $$select kr_quote_api.choose_quote(p_quote_id,p_version,p_interested)$$;
revoke all on function public.kr_customer_quotes_v1(),public.kr_company_quotes_v1(),public.kr_company_save_quote_v1(text,uuid,integer,text,uuid),public.kr_company_withdraw_quote_v1(uuid,uuid),public.kr_customer_choose_quote_v1(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.kr_customer_quotes_v1(),public.kr_company_quotes_v1(),public.kr_company_save_quote_v1(text,uuid,integer,text,uuid),public.kr_company_withdraw_quote_v1(uuid,uuid),public.kr_customer_choose_quote_v1(uuid,uuid,boolean) to authenticated;
commit;
