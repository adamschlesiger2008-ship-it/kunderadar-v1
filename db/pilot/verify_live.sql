-- Run ONLY against a fresh or owner-approved isolated pilot. Synthetic identities
-- inserted inside a transaction, never real auth accounts, no emails sent.
-- The entire transaction rolls back; assertions abort on any failed boundary.
begin;
insert into auth.users(id) values
 ('a0000000-0000-4000-8000-000000000001'),
 ('a0000000-0000-4000-8000-000000000002'),
 ('a0000000-0000-4000-8000-000000000003'),
 ('a0000000-0000-4000-8000-000000000004'),
 ('a0000000-0000-4000-8000-000000000005');
insert into public.kr_profiles(user_id,account_type,display_name) values
 ('a0000000-0000-4000-8000-000000000001','person','Fiktiv kunde A'),
 ('a0000000-0000-4000-8000-000000000002','person','Fiktiv kunde B'),
 ('a0000000-0000-4000-8000-000000000003','company','Fiktiv tømrer'),
 ('a0000000-0000-4000-8000-000000000004','company','Fiktiv VVS'),
 ('a0000000-0000-4000-8000-000000000005','company','Fiktiv udløbet');
insert into public.kr_service_listings(user_id,company_name,cvr,industry,work_type,city,region,contact_email,phone,public_contact_consent,postal_code,hourly_price_dkk_incl_vat)
values
 ('a0000000-0000-4000-8000-000000000003','Fiktiv tømrer','00000003','Tømrer','Test','Testby','Midtjylland','test@example.invalid','11111111',true,'7500',450),
 ('a0000000-0000-4000-8000-000000000004','Fiktiv VVS','00000004','VVS','Test','Testby','Midtjylland','test@example.invalid','11111111',true,'7500',490),
 ('a0000000-0000-4000-8000-000000000005','Fiktiv udløbet','00000005','Tømrer','Test','Testby','Midtjylland','test@example.invalid','11111111',true,'7500',300);
update public.kr_service_listings set approved=true where user_id in ('a0000000-0000-4000-8000-000000000003','a0000000-0000-4000-8000-000000000004','a0000000-0000-4000-8000-000000000005');
update public.kr_service_listings set subscription_until=now()-interval '1 hour' where user_id='a0000000-0000-4000-8000-000000000005';
do $$begin
  if (select count(*) from kr_private.trial_history where cvr in ('00000003','00000004','00000005'))<>3 then raise exception 'trial history'; end if;
  if (select subscription_until from public.kr_service_listings where cvr='00000003')<> (select started_at+interval '336 hours' from kr_private.trial_history where cvr='00000003') then raise exception 'trial duration'; end if;
end$$;
set local role anon;
do $$begin
  if (select count(*) from public.kr_directory_v1 where company_name like 'Fiktiv %')<>2 then raise exception 'public directory visibility'; end if;
  begin perform user_id from public.kr_service_listings; raise exception 'owner id leak'; exception when insufficient_privilege then null; end;
  begin perform public.kr_relevant_jobs_v1(); raise exception 'anonymous job API'; exception when insufficient_privilege then null; end;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
do $$begin
  begin
    perform public.kr_publish_job_v1('b0000000-0000-4000-8000-000000000001','Fiktivt tømrerarbejde','Fiktiv testbeskrivelse','Testby','Tømrer','','11111111',null,false);
    raise exception 'published without permission';
  exception when invalid_parameter_value then null; end;
  perform public.kr_publish_job_v1('b0000000-0000-4000-8000-000000000001','Fiktivt tømrerarbejde','Fiktiv testbeskrivelse','Testby','Tømrer','','11111111','test@example.invalid',true);
  perform public.kr_publish_job_v1('b0000000-0000-4000-8000-000000000001','Fiktivt tømrerarbejde','Fiktiv testbeskrivelse','Testby','Tømrer','','11111111','test@example.invalid',true);
  if (select count(*) from public.kr_my_jobs_v1() where id='b0000000-0000-4000-8000-000000000001')<>1 then raise exception 'duplicate job'; end if;
  begin update public.kr_profiles set account_type='company' where user_id=auth.uid(); raise exception 'profile role change'; exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000002',true);
do $$begin
  if exists(select 1 from public.kr_jobs where id='b0000000-0000-4000-8000-000000000001') then raise exception 'other customer reads job'; end if;
  if public.kr_close_job_v1('b0000000-0000-4000-8000-000000000001') then raise exception 'other customer closes job'; end if;
end$$;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
do $$begin
  if (select count(*) from public.kr_relevant_jobs_v1() where id='b0000000-0000-4000-8000-000000000001')<>1 then raise exception 'matching company missing job'; end if;
  if (select phone from public.kr_job_contact_v1('b0000000-0000-4000-8000-000000000001')) is distinct from '11111111' then raise exception 'matching company missing contact'; end if;
  if not exists(select 1 from public.kr_company_dashboard_v1() where active and relevant_jobs=1) then raise exception 'dashboard count'; end if;
  if exists(select 1 from public.kr_service_listings where user_id='a0000000-0000-4000-8000-000000000004') then raise exception 'other owner listing leak'; end if;
  begin update public.kr_service_listings set subscription_until=now()+interval '10 years' where user_id=auth.uid(); raise exception 'self extension'; exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000004',true);
do $$begin
  if exists(select 1 from public.kr_relevant_jobs_v1() where id='b0000000-0000-4000-8000-000000000001') or exists(select 1 from public.kr_job_contact_v1('b0000000-0000-4000-8000-000000000001')) then raise exception 'wrong branch leak'; end if;
end$$;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000005',true);
do $$begin
  if exists(select 1 from public.kr_job_contact_v1('b0000000-0000-4000-8000-000000000001')) then raise exception 'expired business contact leak'; end if;
end$$;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
do $$begin if not public.kr_close_job_v1('b0000000-0000-4000-8000-000000000001') then raise exception 'own close failed'; end if; end$$;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
do $$begin
  if exists(select 1 from public.kr_job_contact_v1('b0000000-0000-4000-8000-000000000001')) then raise exception 'closed job contact leak'; end if;
end$$;
reset role;
insert into public.kr_tender_opportunities(source_reference,title,authority,geography,branches,deadline,source_url,fetched_at,review_status,reviewed_at) values
 ('TEST-TENDER-OPEN','Fiktivt testudbud','Fiktiv myndighed','Danmark',array['Tømrer'],now()+interval '10 days','https://ted.europa.eu/en/notice/-/detail/000000-2026',now(),'published',now()),
 ('TEST-TENDER-PENDING','Fiktivt afventende udbud','Fiktiv myndighed','Danmark',array['Tømrer'],now()+interval '10 days','https://ted.europa.eu/en/notice/-/detail/000001-2026',now(),'pending',null),
 ('TEST-TENDER-EXPIRED','Fiktivt udløbet udbud','Fiktiv myndighed','Danmark',array['Tømrer'],now()-interval '1 hour','https://ted.europa.eu/en/notice/-/detail/000002-2026',now(),'published',now());
set local role anon;
do $$begin
  begin perform public.kr_relevant_tenders_v1(); raise exception 'anonymous tender API'; exception when insufficient_privilege then null; end;
  begin perform id from public.kr_tender_opportunities; raise exception 'anonymous tender table'; exception when insufficient_privilege then null; end;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
do $$begin
  if (select count(*) from public.kr_relevant_tenders_v1() where source_reference like 'TEST-TENDER-%')<>1 then raise exception 'reviewed relevant tender visibility'; end if;
  if exists(select 1 from public.kr_relevant_tenders_v1() where source_reference in ('TEST-TENDER-PENDING','TEST-TENDER-EXPIRED')) then raise exception 'pending or expired tender leak'; end if;
  begin update public.kr_tender_opportunities set review_status='published' where source_reference='TEST-TENDER-PENDING'; raise exception 'subscriber self-publication'; exception when insufficient_privilege then null; end;
  if public.kr_delete_closed_job_v1('b0000000-0000-4000-8000-000000000001') then raise exception 'non-owner deletion'; end if;
end$$;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000004',true);
do $$begin if exists(select 1 from public.kr_relevant_tenders_v1() where source_reference like 'TEST-TENDER-%') then raise exception 'wrong branch tender leak'; end if; end$$;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000005',true);
do $$begin if exists(select 1 from public.kr_relevant_tenders_v1() where source_reference like 'TEST-TENDER-%') then raise exception 'expired company tender leak'; end if; end$$;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
do $$begin
  if exists(select 1 from public.kr_relevant_tenders_v1() where source_reference like 'TEST-TENDER-%') then raise exception 'consumer tender leak'; end if;
  if not public.kr_delete_closed_job_v1('b0000000-0000-4000-8000-000000000001') then raise exception 'own closed delete failed'; end if;
  if exists(select 1 from public.kr_my_jobs_v1() where id='b0000000-0000-4000-8000-000000000001') then raise exception 'job not deleted'; end if;
end$$;
reset role;
do $$begin
  if exists(select 1 from public.kr_job_contacts where job_id='b0000000-0000-4000-8000-000000000001') then raise exception 'orphan contact after delete'; end if;
end$$;
rollback;
