set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select public.kr_publish_job_v1('20000000-0000-4000-8000-000000000011','Synthetic carpenter job',
  'Synthetic customer work','Testby','Tømrer','Test','11111111',null,true);
select public.kr_publish_job_v1('20000000-0000-4000-8000-000000000012','Synthetic plumbing job',
  'Synthetic customer work','Testby','VVS','Test','11111111',null,true);
select public.test_assert((select count(*)=0 from public.kr_company_dashboard_v1()),'private customer gets no company dashboard');
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000003',false);
select public.test_assert((select count(*)=1 from public.kr_company_dashboard_v1()
  where active and relevant_jobs=1),'active company has exactly one relevant open job in its industry');
select public.test_assert((select company_name='Fictional company' from public.kr_company_dashboard_v1()),'company sees only own listing');
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000004',false);
select public.test_assert((select count(*)=1 from public.kr_company_dashboard_v1()
  where not approved and not active and relevant_jobs=0),'unapproved company sees no job count');
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000005',false);
select public.test_assert((select count(*)=1 from public.kr_company_dashboard_v1()
  where approved and not active and relevant_jobs=0),'expired company sees no job count');
reset role;

set role anon;
do $$ begin
  perform public.kr_company_dashboard_v1();
  raise exception 'FAIL: anonymous could access dashboard';
exception when insufficient_privilege then null;
end $$;
reset role;
select 'PASS: authenticated company dashboard, relevant counts, inactive accounts and private access' as result;
