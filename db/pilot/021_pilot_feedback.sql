-- Private feedback for invited pilot users. No notification or external delivery.
begin;
create schema kr_feedback_api;
revoke all on schema kr_feedback_api from public,anon,authenticated,service_role;
grant usage on schema kr_feedback_api to authenticated;

create table kr_private.pilot_feedback (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.kr_profiles(user_id) on delete cascade,
 request_id uuid not null,
 account_type text not null check(account_type in ('person','company')),
 category text not null check(category in ('bug','idea','other')),
 body text not null check(char_length(body) between 10 and 1000 and body=btrim(body)),
 status text not null default 'new' check(status in ('new','in_review','resolved')),
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 unique(user_id,request_id)
);
alter table kr_private.pilot_feedback enable row level security;
revoke all on kr_private.pilot_feedback from public,anon,authenticated,service_role;
create index pilot_feedback_owner_date_idx on kr_private.pilot_feedback(user_id,created_at desc);
create index pilot_feedback_status_date_idx on kr_private.pilot_feedback(status,created_at desc,id);

-- A company awaiting approval or expired can report trouble, but an
-- uninvited account, operator (even disabled) or unconfirmed account cannot.
create function kr_feedback_api.actor() returns text
language sql stable security definer set search_path='' as $$
 select p.account_type from public.kr_profiles p join auth.users u on u.id=p.user_id
 where p.user_id=auth.uid() and u.email_confirmed_at is not null
 and p.account_type in ('person','company')
 and not exists(select 1 from kr_private.pilot_operators o where o.user_id=p.user_id)
$$;
create function kr_feedback_api.submit(p_request_id uuid,p_category text,p_body text) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor text; clean text; existing kr_private.pilot_feedback%rowtype; result uuid;
begin
 actor:=kr_feedback_api.actor();
 if actor is null then raise exception using errcode='42501',message='Pilot feedback requires a verified participant';end if;
 clean:=btrim(p_body);
 if p_request_id is null or p_category is null or p_category not in ('bug','idea','other') or clean is null or char_length(clean) not between 10 and 1000 or char_length(btrim(clean,E' \r\n\t'))<10 then
  raise exception using errcode='22023',message='Invalid feedback';end if;
 -- Lock owning profile to serialize submission limits and identical retries.
 perform 1 from public.kr_profiles p where p.user_id=auth.uid() for update;
 if not found or kr_feedback_api.actor() is distinct from actor then raise exception using errcode='42501',message='Pilot participant unavailable';end if;
 select * into existing from kr_private.pilot_feedback f where f.user_id=auth.uid() and f.request_id=p_request_id;
 if found then
  if existing.category<>p_category or existing.body<>clean then raise exception using errcode='22023',message='Request already used';end if;
  return existing.id;
 end if;
 if (select count(*) from kr_private.pilot_feedback f where f.user_id=auth.uid())>=20 or
    (select count(*) from kr_private.pilot_feedback f where f.user_id=auth.uid() and f.created_at>now()-interval '10 minutes')>=3 then
  raise exception using errcode='22023',message='Pilot feedback limit reached';end if;
 insert into kr_private.pilot_feedback(user_id,request_id,account_type,category,body)
 values(auth.uid(),p_request_id,actor,p_category,clean) returning id into result;
 return result;
end $$;
create function kr_feedback_api.mine() returns table(id uuid,account_type text,category text,body text,status text,created_at timestamptz,updated_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if kr_feedback_api.actor() is null then raise exception using errcode='42501',message='Pilot participant required';end if;
 return query select f.id,f.account_type,f.category,f.body,f.status,f.created_at,f.updated_at from kr_private.pilot_feedback f
 where f.user_id=auth.uid() order by f.created_at desc,f.id limit 20;
end $$;
create function kr_feedback_api.queue(p_status text) returns table(id uuid,account_type text,category text,body text,status text,created_at timestamptz,updated_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not kr_operator_api.is_operator() then raise exception using errcode='42501',message='Operator access required';end if;
 if p_status is null or p_status not in ('all','new','in_review','resolved') then raise exception using errcode='22023',message='Invalid status';end if;
 return query select f.id,f.account_type,f.category,f.body,f.status,f.created_at,f.updated_at from kr_private.pilot_feedback f
 where p_status='all' or f.status=p_status
 order by case f.status when 'new' then 0 when 'in_review' then 1 else 2 end,f.created_at desc,f.id limit 100;
end $$;
create function kr_feedback_api.set_status(p_id uuid,p_expected text,p_status text) returns text
language plpgsql security definer set search_path='' as $$
declare previous text;
begin
 if auth.uid() is null or not kr_operator_api.is_operator() then raise exception using errcode='42501',message='Operator access required';end if;
 if p_id is null or p_status is null or p_expected is null or p_status not in ('new','in_review','resolved') or p_expected not in ('new','in_review','resolved') then
  raise exception using errcode='22023',message='Invalid status';end if;
 select f.status into previous from kr_private.pilot_feedback f where f.id=p_id for update;
 if not found then raise exception using errcode='22023',message='Feedback unavailable';end if;
 if previous=p_status then return previous;end if;
 if previous<>p_expected then raise exception using errcode='22023',message='Feedback changed; refresh';end if;
 update kr_private.pilot_feedback f set status=p_status,updated_at=clock_timestamp() where f.id=p_id;
 return p_status;
end $$;
revoke all on function kr_feedback_api.actor(),kr_feedback_api.submit(uuid,text,text),kr_feedback_api.mine(),kr_feedback_api.queue(text),kr_feedback_api.set_status(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function kr_feedback_api.submit(uuid,text,text),kr_feedback_api.mine(),kr_feedback_api.queue(text),kr_feedback_api.set_status(uuid,text,text) to authenticated;
create function public.kr_feedback_submit_v1(p_request_id uuid,p_category text,p_body text) returns uuid language sql security invoker set search_path='' as $$select kr_feedback_api.submit(p_request_id,p_category,p_body)$$;
create function public.kr_feedback_mine_v1() returns table(id uuid,account_type text,category text,body text,status text,created_at timestamptz,updated_at timestamptz) language sql stable security invoker set search_path='' as $$select * from kr_feedback_api.mine()$$;
create function public.kr_operator_feedback_v1(p_status text) returns table(id uuid,account_type text,category text,body text,status text,created_at timestamptz,updated_at timestamptz) language sql stable security invoker set search_path='' as $$select * from kr_feedback_api.queue(p_status)$$;
create function public.kr_operator_feedback_status_v1(p_id uuid,p_expected text,p_status text) returns text language sql security invoker set search_path='' as $$select kr_feedback_api.set_status(p_id,p_expected,p_status)$$;
revoke all on function public.kr_feedback_submit_v1(uuid,text,text),public.kr_feedback_mine_v1(),public.kr_operator_feedback_v1(text),public.kr_operator_feedback_status_v1(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.kr_feedback_submit_v1(uuid,text,text),public.kr_feedback_mine_v1(),public.kr_operator_feedback_v1(text),public.kr_operator_feedback_status_v1(uuid,text,text) to authenticated;
commit;
