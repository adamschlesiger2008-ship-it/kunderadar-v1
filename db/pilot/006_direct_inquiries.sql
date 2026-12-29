-- Private direct offer requests. Isolated pilot only until explicitly approved for launch.
begin;
create table public.kr_direct_inquiries (
 id uuid primary key default gen_random_uuid(),
 customer_id uuid not null references auth.users(id) on delete cascade,
 listing_id uuid not null references public.kr_service_listings(id) on delete cascade,
 recipient_name text not null check (char_length(btrim(recipient_name)) between 2 and 160),
 title text not null check (char_length(btrim(title)) between 5 and 160),
 description text not null check (char_length(btrim(description)) between 10 and 2000),
 city text not null check (char_length(btrim(city)) between 1 and 120),
 status text not null default 'draft' check (status in ('draft','open','closed')),
 share_contact boolean not null default false,
 created_at timestamptz not null default now(),
 check (status <> 'open' or share_contact)
);
create table public.kr_inquiry_contacts (
 inquiry_id uuid primary key references public.kr_direct_inquiries(id) on delete cascade,
 phone text not null check (phone ~ '^[+0-9 ()-]{5,30}$' and char_length(regexp_replace(phone,'[^0-9]','','g')) between 5 and 17),
 email text check (email is null or (char_length(email)<=254 and email ~ '^[^[:space:]@<>]+@[^[:space:]@<>]+[.][^[:space:]@<>]+$'))
);
alter table public.kr_direct_inquiries enable row level security;
alter table public.kr_inquiry_contacts enable row level security;
revoke all on public.kr_direct_inquiries, public.kr_inquiry_contacts from public, anon, authenticated;
grant select on public.kr_direct_inquiries to authenticated;
grant insert(id,customer_id,listing_id,title,description,city,status,share_contact),
 update(status,share_contact), delete on public.kr_direct_inquiries to authenticated;
grant select, insert(inquiry_id,phone,email) on public.kr_inquiry_contacts to authenticated;

-- The anonymous directory has safe public fields, but authenticated accounts
-- may not read arbitrary base listing rows. This private, non-API trigger is
-- narrowly scoped: validate recipient and take its name from the database.
create function kr_private.validate_inquiry_recipient() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.customer_id is distinct from auth.uid() or not exists(
  select 1 from public.kr_profiles where user_id=auth.uid() and account_type='person'
 ) then raise exception using errcode='42501',message='Private customer required'; end if;
 select s.company_name into new.recipient_name from public.kr_service_listings s
 where s.id=new.listing_id and s.approved and s.public_contact_consent
   and s.subscription_until>now();
 if not found then raise exception using errcode='42501',message='Recipient not available'; end if;
 return new;
end $$;
revoke all on function kr_private.validate_inquiry_recipient() from public,anon,authenticated;
create trigger kr_validate_inquiry_recipient before insert on public.kr_direct_inquiries
 for each row execute function kr_private.validate_inquiry_recipient();
create policy kr_inquiry_read on public.kr_direct_inquiries for select to authenticated using (
 customer_id=(select auth.uid()) or (
 status='open' and share_contact and exists(
 select 1 from public.kr_service_listings s join public.kr_profiles p on p.user_id=s.user_id
 where s.id=kr_direct_inquiries.listing_id and s.user_id=(select auth.uid())
 and p.account_type='company' and s.approved and s.public_contact_consent and s.subscription_until>now()
 )));
create policy kr_inquiry_insert on public.kr_direct_inquiries for insert to authenticated with check (
 customer_id=(select auth.uid()) and status='draft' and share_contact
 and exists(select 1 from public.kr_profiles p where p.user_id=(select auth.uid()) and p.account_type='person'));
create policy kr_inquiry_edit on public.kr_direct_inquiries for update to authenticated using (
 customer_id=(select auth.uid()) and status in ('draft','open'))
 with check(customer_id=(select auth.uid()) and ((status='open' and share_contact) or (status='closed' and not share_contact)));
create policy kr_inquiry_delete on public.kr_direct_inquiries for delete to authenticated
 using (customer_id=(select auth.uid()) and status='closed');
create policy kr_inquiry_contact_insert on public.kr_inquiry_contacts for insert to authenticated with check (
 exists(select 1 from public.kr_direct_inquiries i where i.id=inquiry_id and i.customer_id=(select auth.uid()) and i.status='draft'));
create policy kr_inquiry_contact_read on public.kr_inquiry_contacts for select to authenticated using (
 exists(select 1 from public.kr_direct_inquiries i where i.id=inquiry_id
 and (i.customer_id=(select auth.uid()) or (i.status='open' and i.share_contact))));
create function kr_private.require_inquiry_contact() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if new.status='open' and not exists(select 1 from public.kr_inquiry_contacts c where c.inquiry_id=new.id) then
  raise exception using errcode='23514',message='Contact required for open inquiry';
 end if;
 if old.status='closed' and new.status<>'closed' then
  raise exception using errcode='23514',message='Closed inquiry cannot be reopened';
 end if;
 return new;
end $$;
revoke all on function kr_private.require_inquiry_contact() from public,anon,authenticated;
create trigger kr_require_inquiry_contact before update on public.kr_direct_inquiries
 for each row execute function kr_private.require_inquiry_contact();
create index kr_inquiry_customer_idx on public.kr_direct_inquiries(customer_id,created_at desc);
create index kr_inquiry_listing_idx on public.kr_direct_inquiries(listing_id,created_at desc);

create function public.kr_create_inquiry_v1(p_request_id uuid,p_listing_id uuid,p_title text,p_description text,p_city text,
 p_phone text,p_email text,p_allow_contact boolean) returns uuid
language plpgsql security invoker set search_path='' as $$
declare
 v_user uuid:=auth.uid();
 v_title text:=btrim(coalesce(p_title,''));
 v_description text:=btrim(coalesce(p_description,''));
 v_city text:=btrim(coalesce(p_city,''));
 v_phone text:=btrim(coalesce(p_phone,''));
 v_email text:=nullif(btrim(coalesce(p_email,'')),'');
 v_created uuid;
begin
 if v_user is null or not exists(select 1 from public.kr_profiles where user_id=v_user and account_type='person') then
  raise exception using errcode='42501',message='Private customer required';
 end if;
 if p_request_id is null or p_listing_id is null or p_allow_contact is distinct from true
 or char_length(v_title) not between 5 and 160 or char_length(v_description) not between 10 and 2000
 or char_length(v_city) not between 1 and 120 or v_phone !~ '^[+0-9 ()-]{5,30}$'
 or char_length(regexp_replace(v_phone,'[^0-9]','','g')) not between 5 and 17
 or (v_email is not null and (char_length(v_email)>254 or v_email !~ '^[^[:space:]@<>]+@[^[:space:]@<>]+[.][^[:space:]@<>]+$')) then
  raise exception using errcode='22023',message='Inquiry details or consent invalid';
 end if;
 -- An exact retry is safe even if the recipient has since become inactive.
 if exists(select 1 from public.kr_direct_inquiries i join public.kr_inquiry_contacts c on c.inquiry_id=i.id
 where i.id=p_request_id and i.customer_id=v_user and i.listing_id=p_listing_id and i.status='open' and i.share_contact
 and i.title=v_title and i.description=v_description and i.city=v_city and c.phone=v_phone and c.email is not distinct from v_email)
 then return p_request_id; end if;
 insert into public.kr_direct_inquiries(id,customer_id,listing_id,title,description,city,status,share_contact)
 values(p_request_id,v_user,p_listing_id,v_title,v_description,v_city,'draft',true)
 on conflict(id) do nothing returning id into v_created;
 if v_created is null then
  if exists(select 1 from public.kr_direct_inquiries i join public.kr_inquiry_contacts c on c.inquiry_id=i.id
  where i.id=p_request_id and i.customer_id=v_user and i.listing_id=p_listing_id and i.status='open' and i.share_contact
  and i.title=v_title and i.description=v_description and i.city=v_city and c.phone=v_phone and c.email is not distinct from v_email)
  then return p_request_id; end if;
  raise exception using errcode='22023',message='Request cannot be reused';
 end if;
 insert into public.kr_inquiry_contacts(inquiry_id,phone,email) values(v_created,v_phone,v_email);
 update public.kr_direct_inquiries set status='open' where id=v_created and customer_id=v_user and status='draft';
 if not found then raise exception using errcode='42501',message='Inquiry could not be opened'; end if;
 return v_created;
end $$;
create function public.kr_my_inquiries_v1()
returns table(id uuid,listing_id uuid,recipient_name text,title text,description text,city text,status text,created_at timestamptz)
language sql stable security invoker set search_path='' as $$
 select i.id,i.listing_id,i.recipient_name,i.title,i.description,i.city,i.status,i.created_at
 from public.kr_direct_inquiries i where i.customer_id=(select auth.uid())
 order by i.created_at desc,i.id limit 100;
$$;
create function public.kr_company_inquiries_v1()
returns table(id uuid,title text,description text,city text,created_at timestamptz)
language sql stable security invoker set search_path='' as $$
 select i.id,i.title,i.description,i.city,i.created_at from public.kr_direct_inquiries i
 where i.status='open' and i.share_contact
 and exists(select 1 from public.kr_service_listings s where s.id=i.listing_id and s.user_id=(select auth.uid()))
 order by i.created_at desc,i.id limit 100;
$$;
create function public.kr_company_inquiry_count_v1() returns bigint
language sql stable security invoker set search_path='' as $$
 select count(*) from public.kr_direct_inquiries i where i.status='open' and i.share_contact
 and exists(select 1 from public.kr_service_listings s where s.id=i.listing_id and s.user_id=(select auth.uid()));
$$;
create function public.kr_inquiry_contact_v1(p_inquiry_id uuid) returns table(phone text,email text)
language sql stable security invoker set search_path='' as $$
 select c.phone,c.email from public.kr_inquiry_contacts c join public.kr_direct_inquiries i on i.id=c.inquiry_id
 where i.id=p_inquiry_id and i.status='open' and i.share_contact
 and exists(select 1 from public.kr_service_listings s where s.id=i.listing_id and s.user_id=(select auth.uid()));
$$;
create function public.kr_close_inquiry_v1(p_inquiry_id uuid) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
 update public.kr_direct_inquiries set status='closed',share_contact=false
 where id=p_inquiry_id and customer_id=(select auth.uid()) and status in ('draft','open');
 if found then return true; end if;
 return exists(select 1 from public.kr_direct_inquiries where id=p_inquiry_id and customer_id=(select auth.uid()) and status='closed');
end $$;
create function public.kr_delete_closed_inquiry_v1(p_inquiry_id uuid) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
 delete from public.kr_direct_inquiries where id=p_inquiry_id and customer_id=(select auth.uid()) and status='closed';
 return found;
end $$;
revoke all on function public.kr_create_inquiry_v1(uuid,uuid,text,text,text,text,text,boolean),
 public.kr_my_inquiries_v1(),public.kr_company_inquiries_v1(),public.kr_company_inquiry_count_v1(),
 public.kr_inquiry_contact_v1(uuid),public.kr_close_inquiry_v1(uuid),public.kr_delete_closed_inquiry_v1(uuid)
 from public,anon,authenticated;
grant execute on function public.kr_create_inquiry_v1(uuid,uuid,text,text,text,text,text,boolean),
 public.kr_my_inquiries_v1(),public.kr_company_inquiries_v1(),public.kr_company_inquiry_count_v1(),
 public.kr_inquiry_contact_v1(uuid),public.kr_close_inquiry_v1(uuid),public.kr_delete_closed_inquiry_v1(uuid)
 to authenticated;
commit;
