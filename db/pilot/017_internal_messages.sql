-- Private in-portal text conversations, scoped to an existing legitimate
-- customer/company relationship. No email, push, payment or external delivery.
begin;
create schema kr_message_api;
revoke all on schema kr_message_api from public,anon,authenticated;
grant usage on schema kr_message_api to authenticated;

create table kr_private.message_threads (
 id uuid primary key default gen_random_uuid(),
 listing_id uuid not null references public.kr_service_listings(id) on delete cascade,
 identity_version uuid not null,
 job_id uuid references public.kr_jobs(id) on delete cascade,
 inquiry_id uuid references public.kr_direct_inquiries(id) on delete cascade,
 updated_at timestamptz not null default clock_timestamp(),
 check((job_id is not null) <> (inquiry_id is not null)),
 unique(listing_id,identity_version,job_id),
 unique(listing_id,identity_version,inquiry_id)
);
create table kr_private.thread_messages (
 id uuid primary key default gen_random_uuid(),
 thread_id uuid not null references kr_private.message_threads(id) on delete cascade,
 sender text not null check(sender in ('person','company')),
 request_id uuid not null,
 body text not null check(char_length(body) between 1 and 1500 and body= btrim(body)),
 created_at timestamptz not null default clock_timestamp(),
 read_at timestamptz,
 unique(thread_id,sender,request_id)
);
alter table kr_private.message_threads enable row level security;
alter table kr_private.thread_messages enable row level security;
revoke all on kr_private.message_threads,kr_private.thread_messages from public,anon,authenticated;
create index message_threads_job_idx on kr_private.message_threads(job_id) where job_id is not null;
create index message_threads_inquiry_idx on kr_private.message_threads(inquiry_id) where inquiry_id is not null;
create index thread_messages_page_idx on kr_private.thread_messages(thread_id,created_at desc,id desc);
create index thread_messages_unread_idx on kr_private.thread_messages(thread_id,sender) where read_at is null;

-- The view is private. Both sides lose visibility when access, consent or
-- verified identity changes or the source closes. No contact data copied.
create view kr_private.visible_message_threads with (security_invoker=true) as
 select t.id as thread_id,case when t.job_id is not null then 'job' else 'inquiry' end as kind,
 coalesce(t.job_id,t.inquiry_id) as source_id,s.company_name,s.user_id as company_user_id,
 coalesce(j.customer_id,i.customer_id) as customer_id,coalesce(j.title,i.title) as source_title,t.updated_at
 from kr_private.message_threads t
 join public.kr_service_listings s on s.id=t.listing_id and s.identity_version=t.identity_version
 join public.kr_profiles p on p.user_id=s.user_id and p.account_type='company'
 left join public.kr_jobs j on j.id=t.job_id and j.status='published' and j.share_phone_with_verified_companies
 and (case when j.industry='Automekaniker' then 'Mekaniker' else j.industry end)
     =(case when s.industry='Automekaniker' then 'Mekaniker' else s.industry end)
 left join public.kr_direct_inquiries i on i.id=t.inquiry_id and i.status='open' and i.share_contact
 and i.listing_id=s.id and i.recipient_identity_version=s.identity_version
 join public.kr_profiles c on c.user_id=coalesce(j.customer_id,i.customer_id) and c.account_type='person'
 where s.approved and s.public_contact_consent and s.subscription_until>now();
revoke all on kr_private.visible_message_threads from public,anon,authenticated;

-- A thread can be opened only on a current quote for a public job, or on
-- an existing direct inquiry to its exact verified recipient. No arbitrary
-- contact lookup or sender/recipient user IDs supplied by the browser.
create function kr_message_api.start_thread(p_kind text,p_source_id uuid,p_quote_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare listing uuid; identity uuid; owner_id uuid; s public.kr_service_listings%rowtype; actor text; result uuid;
begin
 select account_type into actor from public.kr_profiles where user_id=auth.uid();
 if actor is null or actor not in ('person','company') or p_source_id is null or p_kind is null or p_kind not in ('job','inquiry') then
  raise exception using errcode='42501',message='Conversation not available'; end if;
 if p_kind='job' then
  select q.listing_id,q.identity_version,j.customer_id into listing,identity,owner_id
  from kr_private.company_quotes q join public.kr_jobs j on j.id=q.job_id
  where q.id=p_quote_id and j.id=p_source_id;
 else
  if p_quote_id is not null then raise exception using errcode='22023',message='Invalid conversation source'; end if;
  select i.listing_id,i.recipient_identity_version,i.customer_id into listing,identity,owner_id
  from public.kr_direct_inquiries i where i.id=p_source_id;
 end if;
 if listing is null or (actor='person' and owner_id is distinct from auth.uid()) then
  raise exception using errcode='42501',message='Conversation not available'; end if;
 -- Lock listing before source: same ordering as quote writes.
 select a.* into s from public.kr_service_listings a join public.kr_profiles p on p.user_id=a.user_id
 where a.id=listing and a.identity_version=identity and p.account_type='company'
 and a.approved and a.public_contact_consent and a.subscription_until>now()
 and (actor='person' or a.user_id=auth.uid()) for share of a;
 if not found then raise exception using errcode='42501',message='Conversation not available'; end if;
 if p_kind='job' then
  perform 1 from public.kr_jobs j where j.id=p_source_id and j.customer_id=owner_id and j.status='published'
  and j.share_phone_with_verified_companies
  and (case when j.industry='Automekaniker' then 'Mekaniker' else j.industry end)
      =(case when s.industry='Automekaniker' then 'Mekaniker' else s.industry end) for update;
  if not found or not exists(select 1 from kr_private.company_quotes q where q.id=p_quote_id and q.job_id=p_source_id and q.listing_id=s.id and q.identity_version=s.identity_version) then
   raise exception using errcode='42501',message='Conversation not available'; end if;
 else
  perform 1 from public.kr_direct_inquiries i where i.id=p_source_id and i.customer_id=owner_id and i.listing_id=s.id
   and i.recipient_identity_version=s.identity_version and i.status='open' and i.share_contact for update;
  if not found then raise exception using errcode='42501',message='Conversation not available'; end if;
 end if;
 if not exists(select 1 from public.kr_profiles where user_id=owner_id and account_type='person') then
  raise exception using errcode='42501',message='Conversation not available'; end if;
 select t.id into result from kr_private.message_threads t where t.listing_id=s.id and t.identity_version=s.identity_version
 and (case when p_kind='job' then t.job_id else t.inquiry_id end)=p_source_id;
 if found then return result; end if;
 insert into kr_private.message_threads(listing_id,identity_version,job_id,inquiry_id)
 values(s.id,s.identity_version,case when p_kind='job' then p_source_id end,case when p_kind='inquiry' then p_source_id end)
 returning id into result;
 return result;
end $$;

-- Internal helper runs only with the checked API's privileges. Recheck
-- participant access after taking locks to serialize against close/delete,
-- CVR replacement and revocation. No caller-supplied role.
create function kr_message_api.lock_participant(p_thread_id uuid)
returns text language plpgsql security invoker set search_path='' as $$
declare t kr_private.message_threads%rowtype; actor text;
begin
 select p.account_type into actor from public.kr_profiles p where p.user_id=auth.uid();
 if actor is null or not exists(select 1 from kr_private.visible_message_threads v where v.thread_id=p_thread_id
  and ((actor='person' and v.customer_id=auth.uid()) or (actor='company' and v.company_user_id=auth.uid()))) then
  raise exception using errcode='42501',message='Conversation not available'; end if;
 select * into t from kr_private.message_threads where id=p_thread_id;
 if not found then raise exception using errcode='42501',message='Conversation not available'; end if;
 perform 1 from public.kr_service_listings where id=t.listing_id and identity_version=t.identity_version for share;
 if not found then raise exception using errcode='42501',message='Conversation not available'; end if;
 if t.job_id is not null then perform 1 from public.kr_jobs where id=t.job_id for update;
 else perform 1 from public.kr_direct_inquiries where id=t.inquiry_id for update; end if;
 if not found or not exists(select 1 from kr_private.visible_message_threads v where v.thread_id=p_thread_id
  and ((actor='person' and v.customer_id=auth.uid()) or (actor='company' and v.company_user_id=auth.uid()))) then
  raise exception using errcode='42501',message='Conversation not available'; end if;
 return actor;
end $$;

create function kr_message_api.inbox()
returns table(thread_id uuid,kind text,source_id uuid,source_title text,counterpart text,updated_at timestamptz,unread_count integer)
language sql stable security definer set search_path='' as $$
 select v.thread_id,v.kind,v.source_id,v.source_title,case when p.account_type='person' then v.company_name else 'Privatkunde' end,v.updated_at,
 (select count(*)::integer from kr_private.thread_messages m where m.thread_id=v.thread_id and m.sender<>p.account_type and m.read_at is null)
 from kr_private.visible_message_threads v join public.kr_profiles p on p.user_id=auth.uid()
 where (p.account_type='person' and v.customer_id=auth.uid()) or (p.account_type='company' and v.company_user_id=auth.uid())
 order by v.updated_at desc,v.thread_id limit 200;
$$;

-- Keyset pagination, latest 50 first. Cursor must belong to this conversation.
create function kr_message_api.read_thread(p_thread_id uuid,p_before_id uuid)
returns table(message_id uuid,direction text,body text,created_at timestamptz,unread boolean)
language plpgsql stable security definer set search_path='' as $$
declare actor text; cursor_at timestamptz;
begin
 select p.account_type into actor from public.kr_profiles p where p.user_id=auth.uid();
 if actor is null or not exists(select 1 from kr_private.visible_message_threads v where v.thread_id=p_thread_id
  and ((actor='person' and v.customer_id=auth.uid()) or (actor='company' and v.company_user_id=auth.uid()))) then
  raise exception using errcode='42501',message='Conversation not available'; end if;
 if p_before_id is not null then
  select m.created_at into cursor_at from kr_private.thread_messages m where m.id=p_before_id and m.thread_id=p_thread_id;
  if not found then raise exception using errcode='22023',message='Invalid message cursor'; end if;
 end if;
 return query select m.id,case when m.sender=actor then 'mine' else 'theirs' end,m.body,m.created_at,
 (m.sender<>actor and m.read_at is null)
 from kr_private.thread_messages m where m.thread_id=p_thread_id and (p_before_id is null or (m.created_at,m.id)<(cursor_at,p_before_id))
 order by m.created_at desc,m.id desc limit 50;
end $$;

create function kr_message_api.send_message(p_thread_id uuid,p_request_id uuid,p_body text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor text; existing kr_private.thread_messages%rowtype; result uuid; clean text;
begin
 clean:=btrim(p_body);
 if p_request_id is null or clean is null or char_length(clean) not between 1 and 1500 or clean !~ '[^[:space:]]' then
  raise exception using errcode='22023',message='Invalid message'; end if;
 actor:=kr_message_api.lock_participant(p_thread_id);
 select * into existing from kr_private.thread_messages where thread_id=p_thread_id and sender=actor and request_id=p_request_id;
 if found then
  if existing.body<>clean then raise exception using errcode='22023',message='Message request already used'; end if;
  return existing.id;
 end if;
 -- Pilot guardrails: reasonable limits without any third-party service.
 if (select count(*) from kr_private.thread_messages where thread_id=p_thread_id)>=1000
 or (select count(*) from kr_private.thread_messages where thread_id=p_thread_id and sender=actor and created_at>clock_timestamp()-interval '5 minutes')>=30 then
  raise exception using errcode='22023',message='Conversation message limit reached'; end if;
 insert into kr_private.thread_messages(thread_id,sender,request_id,body) values(p_thread_id,actor,p_request_id,clean)
 returning id into result;
 update kr_private.message_threads set updated_at=clock_timestamp() where id=p_thread_id;
 return result;
end $$;

-- Mark only the messages actually shown, and only incoming ones. A newly
-- arrived message remains unread until separately displayed and marked.
create function kr_message_api.mark_read(p_thread_id uuid,p_message_ids uuid[])
returns integer language plpgsql security definer set search_path='' as $$
declare actor text; n integer;
begin
 if p_message_ids is null or cardinality(p_message_ids)>50 or array_position(p_message_ids,null) is not null then
  raise exception using errcode='22023',message='Invalid read receipt'; end if;
 actor:=kr_message_api.lock_participant(p_thread_id);
 update kr_private.thread_messages set read_at=clock_timestamp()
 where thread_id=p_thread_id and id=any(p_message_ids) and sender<>actor and read_at is null;
 get diagnostics n = row_count;
 return n;
end $$;

revoke all on function kr_message_api.start_thread(text,uuid,uuid),kr_message_api.lock_participant(uuid),kr_message_api.inbox(),kr_message_api.read_thread(uuid,uuid),kr_message_api.send_message(uuid,uuid,text),kr_message_api.mark_read(uuid,uuid[]) from public,anon,authenticated;
grant execute on function kr_message_api.start_thread(text,uuid,uuid),kr_message_api.inbox(),kr_message_api.read_thread(uuid,uuid),kr_message_api.send_message(uuid,uuid,text),kr_message_api.mark_read(uuid,uuid[]) to authenticated;
create function public.kr_message_start_v1(p_kind text,p_source_id uuid,p_quote_id uuid)
returns uuid language sql security invoker set search_path='' as $$select kr_message_api.start_thread(p_kind,p_source_id,p_quote_id)$$;
create function public.kr_message_inbox_v1()
returns table(thread_id uuid,kind text,source_id uuid,source_title text,counterpart text,updated_at timestamptz,unread_count integer)
language sql stable security invoker set search_path='' as $$select * from kr_message_api.inbox()$$;
create function public.kr_message_thread_v1(p_thread_id uuid,p_before_id uuid)
returns table(message_id uuid,direction text,body text,created_at timestamptz,unread boolean)
language sql stable security invoker set search_path='' as $$select * from kr_message_api.read_thread(p_thread_id,p_before_id)$$;
create function public.kr_message_send_v1(p_thread_id uuid,p_request_id uuid,p_body text)
returns uuid language sql security invoker set search_path='' as $$select kr_message_api.send_message(p_thread_id,p_request_id,p_body)$$;
create function public.kr_message_mark_read_v1(p_thread_id uuid,p_message_ids uuid[])
returns integer language sql security invoker set search_path='' as $$select kr_message_api.mark_read(p_thread_id,p_message_ids)$$;
revoke all on function public.kr_message_start_v1(text,uuid,uuid),public.kr_message_inbox_v1(),public.kr_message_thread_v1(uuid,uuid),public.kr_message_send_v1(uuid,uuid,text),public.kr_message_mark_read_v1(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.kr_message_start_v1(text,uuid,uuid),public.kr_message_inbox_v1(),public.kr_message_thread_v1(uuid,uuid),public.kr_message_send_v1(uuid,uuid,text),public.kr_message_mark_read_v1(uuid,uuid[]) to authenticated;
commit;
