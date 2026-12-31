-- Company-owned work progress and read-only live subscription status.
-- No contact data copied, no payment or trial entitlement writes.
begin;
create schema kr_company_api;
revoke all on schema kr_company_api from public,anon,authenticated;
grant usage on schema kr_company_api to authenticated;

create table kr_private.company_lead_work (
 id uuid primary key default gen_random_uuid(),
 listing_id uuid not null references public.kr_service_listings(id) on delete cascade,
 identity_version uuid not null,
 job_id uuid references public.kr_jobs(id) on delete cascade,
 inquiry_id uuid references public.kr_direct_inquiries(id) on delete cascade,
 stage text not null check(stage in ('contacted','quote_sent','won','not_relevant')),
 updated_at timestamptz not null default now(),
 check((job_id is not null) <> (inquiry_id is not null)),
 unique(listing_id,identity_version,job_id),
 unique(listing_id,identity_version,inquiry_id)
);
alter table kr_private.company_lead_work enable row level security;
revoke all on kr_private.company_lead_work from public,anon,authenticated;
create index company_lead_work_job_idx on kr_private.company_lead_work(job_id) where job_id is not null;
create index company_lead_work_inquiry_idx on kr_private.company_lead_work(inquiry_id) where inquiry_id is not null;

-- Match the existing contact eligibility rules on each read. Return no
-- source details/contacts, just private progress for still-visible items.
create function kr_company_api.lead_stages()
returns table(kind text,source_id uuid,stage text,updated_at timestamptz)
language sql stable security definer set search_path='' as $$
 select case when w.job_id is not null then 'job' else 'inquiry' end,
 coalesce(w.job_id,w.inquiry_id),w.stage,w.updated_at
 from kr_private.company_lead_work w
 join public.kr_service_listings s on s.id=w.listing_id and s.identity_version=w.identity_version
 join public.kr_profiles p on p.user_id=s.user_id and p.account_type='company'
 where s.user_id=auth.uid() and s.approved and s.public_contact_consent and s.subscription_until>now()
 and (
  w.job_id is not null and exists (
   select 1 from public.kr_jobs j where j.id=w.job_id and j.status='published' and j.share_phone_with_verified_companies
    and (case when j.industry='Automekaniker' then 'Mekaniker' else j.industry end)
      =(case when s.industry='Automekaniker' then 'Mekaniker' else s.industry end)
  )
  or w.inquiry_id is not null and exists (
   select 1 from public.kr_direct_inquiries i where i.id=w.inquiry_id and i.listing_id=s.id
   and i.recipient_identity_version=s.identity_version and i.status='open' and i.share_contact
  )
 )
 -- Same list limits as the existing job/inquiry RPCs, including stable order.
 and (w.job_id in (
  select j.id from public.kr_jobs j where j.status='published' and j.share_phone_with_verified_companies
   and (case when j.industry='Automekaniker' then 'Mekaniker' else j.industry end)
      =(case when s.industry='Automekaniker' then 'Mekaniker' else s.industry end)
  order by j.created_at desc,j.id limit 100
 ) or w.inquiry_id in (
  select i.id from public.kr_direct_inquiries i where i.listing_id=s.id and i.recipient_identity_version=s.identity_version and i.status='open' and i.share_contact
  order by i.created_at desc,i.id limit 100
 ))
 order by w.updated_at desc,w.id;
$$;

create function kr_company_api.set_lead_stage(p_kind text,p_source_id uuid,p_stage text)
returns text language plpgsql security definer set search_path='' as $$
declare s public.kr_service_listings%rowtype;
begin
 if p_kind is null or p_kind not in ('job','inquiry') or p_source_id is null or p_stage is null
 or p_stage not in ('new','contacted','quote_sent','won','not_relevant') then
  raise exception using errcode='22023',message='Invalid work stage';
 end if;
 -- Lock the current verified listing; a CVR swap or revocation cannot
 -- race this write. Lock the source against close/delete as well.
 select a.* into s from public.kr_service_listings a join public.kr_profiles p on p.user_id=a.user_id
 where a.user_id=auth.uid() and p.account_type='company' and a.approved and a.public_contact_consent and a.subscription_until>now()
 for share of a;
 if not found then raise exception using errcode='42501',message='Active company required'; end if;
 if p_kind='job' then
  perform 1 from public.kr_jobs j where j.id=p_source_id and j.status='published' and j.share_phone_with_verified_companies
    and (case when j.industry='Automekaniker' then 'Mekaniker' else j.industry end)
      =(case when s.industry='Automekaniker' then 'Mekaniker' else s.industry end) for share;
 else
  perform 1 from public.kr_direct_inquiries i where i.id=p_source_id and i.listing_id=s.id and i.recipient_identity_version=s.identity_version
   and i.status='open' and i.share_contact for share;
 end if;
 if not found then raise exception using errcode='42501',message='Lead not available'; end if;
 if p_stage='new' then
  delete from kr_private.company_lead_work w where w.listing_id=s.id and w.identity_version=s.identity_version
  and (case when p_kind='job' then w.job_id else w.inquiry_id end)=p_source_id;
 elsif p_kind='job' then
  insert into kr_private.company_lead_work(listing_id,identity_version,job_id,stage)
  values(s.id,s.identity_version,p_source_id,p_stage)
  on conflict(listing_id,identity_version,job_id) do update set stage=excluded.stage,updated_at=now();
 else
  insert into kr_private.company_lead_work(listing_id,identity_version,inquiry_id,stage)
  values(s.id,s.identity_version,p_source_id,p_stage)
  on conflict(listing_id,identity_version,inquiry_id) do update set stage=excluded.stage,updated_at=now();
 end if;
 return p_stage;
end $$;

-- Existing live subscription accounting is authoritative. Never accept a mode,
-- company ID or CVR from the caller, and never expose provider references.
create function kr_company_api.subscription()
returns table(billing_status text,plan_code text,plan_name text,monthly_amount_ore integer,paid_until timestamptz,
 processor_connected boolean,customer_mode boolean,launch_price_ore integer)
language sql stable security definer set search_path='' as $$
 select coalesce(b.billing_status,'not_paying'),b.plan_code,b.plan_name,b.monthly_amount_ore,b.paid_until,
 c.processor_connected,c.customer_mode,offer.monthly_price_ore
 from public.kr_profiles p
 left join public.kr_service_listings s on s.user_id=p.user_id
 left join kr_private.billing_overview b on b.listing_id=s.id and b.identity_version=s.identity_version and b.current_identity and b.mode='live'
 cross join kr_private.billing_config c
 left join kr_private.billing_plans offer on offer.code='intro' and offer.launch_available
 where p.user_id=auth.uid() and p.account_type='company' and c.singleton;
$$;

revoke all on function kr_company_api.lead_stages(),kr_company_api.set_lead_stage(text,uuid,text),kr_company_api.subscription() from public,anon,authenticated;
grant execute on function kr_company_api.lead_stages(),kr_company_api.set_lead_stage(text,uuid,text),kr_company_api.subscription() to authenticated;
create function public.kr_company_lead_stages_v1()
returns table(kind text,source_id uuid,stage text,updated_at timestamptz)
language sql stable security invoker set search_path='' as $$select * from kr_company_api.lead_stages()$$;
create function public.kr_company_set_lead_stage_v1(p_kind text,p_source_id uuid,p_stage text)
returns text language sql security invoker set search_path='' as $$select kr_company_api.set_lead_stage(p_kind,p_source_id,p_stage)$$;
create function public.kr_company_subscription_v1()
returns table(billing_status text,plan_code text,plan_name text,monthly_amount_ore integer,paid_until timestamptz,
 processor_connected boolean,customer_mode boolean,launch_price_ore integer)
language sql stable security invoker set search_path='' as $$select * from kr_company_api.subscription()$$;
revoke all on function public.kr_company_lead_stages_v1(),public.kr_company_set_lead_stage_v1(text,uuid,text),public.kr_company_subscription_v1() from public,anon,authenticated;
grant execute on function public.kr_company_lead_stages_v1(),public.kr_company_set_lead_stage_v1(text,uuid,text),public.kr_company_subscription_v1() to authenticated;
commit;
