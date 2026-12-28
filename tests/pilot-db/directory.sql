-- Ran only in the synthetic database. No external review requests.
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000003',false);
update public.kr_service_listings
  set postal_code='7500',hourly_price_dkk_incl_vat=500,price_note='Fiktiv vejledende pris',
      review_profile_url='https://dk.trustpilot.com/review/example.invalid'
  where user_id=auth.uid();
select public.test_assert((select count(*)=1 from public.kr_directory_v1
  where postal_code='7500' and hourly_price_dkk_incl_vat=500),'owner supplies optional public details');
do $$ begin
  update public.kr_service_listings set postal_code='not valid' where user_id=auth.uid();
  raise exception 'FAIL: invalid postal code accepted';
exception when check_violation then null;
end $$;
do $$ begin
  update public.kr_service_listings set hourly_price_dkk_incl_vat=-1 where user_id=auth.uid();
  raise exception 'FAIL: negative price accepted';
exception when check_violation then null;
end $$;
do $$ begin
  update public.kr_service_listings set review_profile_url='https://trustpilot.com.attacker.invalid/review/example.invalid'
    where user_id=auth.uid();
  raise exception 'FAIL: unsafe review URL accepted';
exception when check_violation then null;
end $$;
do $$ begin
  update public.kr_service_listings set subscription_until=now()+interval '10 years' where user_id=auth.uid();
  raise exception 'FAIL: company extends its own subscription';
exception when insufficient_privilege then null;
end $$;

select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000004',false);
update public.kr_service_listings set hourly_price_dkk_incl_vat=1;
select public.test_assert((select count(*)=1 from public.kr_directory_v1 where hourly_price_dkk_incl_vat=500),
  'cannot edit other company; inactive own profile omitted');
reset role;

set role anon;
select public.test_assert((select count(*)=1 from public.kr_directory_v1),'only active approved profile public');
select public.test_assert((select count(*)=1 from public.kr_directory_v1 where postal_code='7500'
  and hourly_price_dkk_incl_vat=500),'anonymous directory reads owner-supplied details');
do $$ begin
  perform user_id from public.kr_service_listings;
  raise exception 'FAIL: anonymous could read underlying owner identifier';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform cvr from public.kr_service_listings;
  raise exception 'FAIL: anonymous could read unneeded CVR directly';
exception when insufficient_privilege then null;
end $$;
reset role;
select 'PASS: directory constraints, owner edit, paid access eligibility, projection and anonymous privacy' as result;
