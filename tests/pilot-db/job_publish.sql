-- All data is fictional; run only after fixture.sql and proposed migration.
-- Assertion helpers remain in this disposable database only.
create function public.test_assert(p_ok boolean,p_message text) returns void language plpgsql
as $$ begin if p_ok is distinct from true then raise exception 'FAIL: %',p_message; end if; end $$;
create function public.test_publish(p_id uuid,p_phone text default '11111111',
  p_allowed boolean default true,p_title text default 'Synthetic garden work') returns uuid
language sql security invoker as $$
  select public.kr_publish_job_v1(p_id,p_title,'Fictional test description','Testby','Gartner',
    'Synthetic work',p_phone,'pilot@example.invalid',p_allowed);
$$;
grant execute on function public.test_assert(boolean,text) to anon, authenticated;
grant execute on function public.test_publish(uuid,text,boolean,text) to anon,authenticated;

set role anon;
do $$ begin
  perform public.test_publish('20000000-0000-4000-8000-000000000001');
  raise exception 'FAIL: anonymous could publish';
exception when insufficient_privilege then null;
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
do $$ begin
  perform public.test_publish('20000000-0000-4000-8000-000000000001','11111111',false);
  raise exception 'FAIL: consent missing';
exception when invalid_parameter_value then null;
end $$;
select public.test_assert((select count(*)=0 from public.kr_jobs),'no job without consent');

do $$ begin
  perform public.test_publish('20000000-0000-4000-8000-000000000002','00000000');
  raise exception 'FAIL: contact constraint should fail';
exception when check_violation then null;
end $$;
select public.test_assert((select count(*)=0 from public.kr_jobs),'atomic rollback when contact write fails');
select public.test_assert((select count(*)=0 from public.kr_job_contacts),'no orphan contact');

select public.test_assert(public.test_publish('20000000-0000-4000-8000-000000000001')
  ='20000000-0000-4000-8000-000000000001'::uuid,'successful publication');
select public.test_assert((select count(*)=1 from public.kr_jobs where status='published'),'one published job');
select public.test_assert((select count(*)=1 from public.kr_job_contacts),'one corresponding contact');
select public.test_assert(public.test_publish('20000000-0000-4000-8000-000000000001')
  ='20000000-0000-4000-8000-000000000001'::uuid,'same request retries safely');
select public.test_assert((select count(*)=1 from public.kr_jobs),'retry does not duplicate');
do $$ begin
  perform public.test_publish('20000000-0000-4000-8000-000000000001','11111111',true,'Changed title');
  raise exception 'FAIL: changed request should be rejected';
exception when invalid_parameter_value then null;
end $$;

select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',false);
select public.test_assert((select count(*)=0 from public.kr_jobs),'other customer cannot read job');
select public.test_assert((select count(*)=0 from public.kr_job_contacts),'other customer cannot read contact');
do $$ begin
  perform public.test_publish('20000000-0000-4000-8000-000000000001');
  raise exception 'FAIL: other customer reused ID';
exception when invalid_parameter_value or insufficient_privilege then null;
end $$;

select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000003',false);
select public.test_assert((select count(*)=1 from public.kr_jobs),'active accepted company can see published job');
select public.test_assert((select count(*)=1 from public.kr_job_contacts),'active accepted company can see consented contact');
do $$ begin
  perform address from public.kr_jobs;
  raise exception 'FAIL: company sees private address';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform public.test_publish('20000000-0000-4000-8000-000000000003');
  raise exception 'FAIL: company publishes as private customer';
exception when insufficient_privilege then null;
end $$;

select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000004',false);
select public.test_assert((select count(*)=0 from public.kr_jobs),'unapproved company cannot see job');
select public.test_assert((select count(*)=0 from public.kr_job_contacts),'unapproved company cannot see contact');
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000005',false);
select public.test_assert((select count(*)=0 from public.kr_jobs),'expired company cannot see job');
select public.test_assert((select count(*)=0 from public.kr_job_contacts),'expired company cannot see contact');

select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
update public.kr_jobs set status='closed',share_phone_with_verified_companies=false
 where id='20000000-0000-4000-8000-000000000001';
do $$ begin
  perform public.test_publish('20000000-0000-4000-8000-000000000001');
  raise exception 'FAIL: retry reopened a closed job';
exception when invalid_parameter_value then null;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000003',false);
select public.test_assert((select count(*)=0 from public.kr_jobs),'closed job no longer visible');
select public.test_assert((select count(*)=0 from public.kr_job_contacts),'withdrawn contact no longer visible');
reset role;

select 'PASS: authentication, explicit contact permission, atomic rollback, idempotency, privacy and expiry' as result;
