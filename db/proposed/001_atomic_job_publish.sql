-- PROPOSED ONLY: apply to an isolated pilot database after review.
-- The existing RLS policies and column grants remain authoritative.
-- No SECURITY DEFINER, no account role changes, no subscription writes.
begin;

create or replace function public.kr_publish_job_v1(
  p_request_id uuid,
  p_title text,
  p_description text,
  p_city text,
  p_industry text,
  p_work_type text,
  p_phone text,
  p_email text,
  p_allow_verified_company_contact boolean
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_title text := btrim(coalesce(p_title, ''));
  v_description text := btrim(coalesce(p_description, ''));
  v_city text := btrim(coalesce(p_city, ''));
  v_industry text := btrim(coalesce(p_industry, ''));
  v_work_type text := btrim(coalesce(p_work_type, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_email text := nullif(btrim(coalesce(p_email, '')), '');
  v_created uuid;
  v_matches boolean;
begin
  if v_user_id is null or not exists (
    select 1 from public.kr_profiles
    where user_id = v_user_id and account_type = 'person'
  ) then
    raise exception using errcode = '42501', message = 'Private customer account required';
  end if;
  if p_request_id is null then
    raise exception using errcode = '22023', message = 'Request ID required';
  end if;
  if p_allow_verified_company_contact is distinct from true then
    raise exception using errcode = '22023', message = 'Explicit contact permission required';
  end if;
  if char_length(v_title) not between 5 and 160
    or char_length(v_description) not between 10 and 2000
    or char_length(v_city) not between 1 and 120
    or char_length(v_work_type) > 160
    or v_industry not in (
      'Tømrer','VVS','Mekaniker','Automekaniker','Elektriker','Maler','Entreprenør',
      'Ejendomsservice','Flytning','Gartner','Gulvlægger','IT og teknik',
      'Murer','Rengøring','Tagdækker','Transport','Andet'
    ) then
    raise exception using errcode = '22023', message = 'Job details invalid';
  end if;
  if char_length(v_phone) > 30 or v_phone !~ '^[+0-9 ()-]{5,30}$'
    or char_length(regexp_replace(v_phone, '[^0-9]', '', 'g')) not between 5 and 17
    or (v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^[:space:]@<>]+@[^[:space:]@<>]+[.][^[:space:]@<>]+$')) then
    raise exception using errcode = '22023', message = 'Contact details invalid';
  end if;

  -- Client-generated opaque ID enables safe retries after a lost response.
  -- All three writes are in the same transaction. No precision address is taken.
  insert into public.kr_jobs (
    id, customer_id, title, description, city, industry, work_type,
    status, share_phone_with_verified_companies
  ) values (
    p_request_id, v_user_id, v_title, v_description, v_city, v_industry, v_work_type,
    'draft', true
  )
  on conflict (id) do nothing
  returning id into v_created;

  if v_created is null then
    -- Only a byte-equivalent retry of our own still-published job is accepted.
    -- Do not reopen closed jobs; do not reveal another customer's record.
    select exists (
      select 1 from public.kr_jobs j join public.kr_job_contacts c on c.job_id = j.id
      where j.id = p_request_id and j.customer_id = v_user_id
        and j.status = 'published' and j.share_phone_with_verified_companies
        and j.title = v_title and j.description = v_description and j.city = v_city
        and j.industry = v_industry and j.work_type = v_work_type
        and c.phone = v_phone and c.email is not distinct from v_email
    ) into v_matches;
    if not v_matches then
      raise exception using errcode = '22023', message = 'Request cannot be reused';
    end if;
    return p_request_id;
  end if;

  insert into public.kr_job_contacts (job_id, phone, email)
  values (v_created, v_phone, v_email);

  update public.kr_jobs set status = 'published'
  where id = v_created and customer_id = v_user_id and status = 'draft';
  if not found then
    raise exception using errcode = '42501', message = 'Job could not be published';
  end if;
  return v_created;
end;
$function$;

revoke all on function public.kr_publish_job_v1(uuid,text,text,text,text,text,text,text,boolean)
  from public, anon, authenticated;
grant execute on function public.kr_publish_job_v1(uuid,text,text,text,text,text,text,text,boolean)
  to authenticated;
commit;
