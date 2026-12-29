-- Synthetic direct-inquiry tests; all records roll back. Never sends mail.
begin;
insert into auth.users(id) values
 ('c1700000-0000-4000-8000-000000000001'),
 ('c1700000-0000-4000-8000-000000000002'),
 ('c1700000-0000-4000-8000-000000000003'),
 ('c1700000-0000-4000-8000-000000000004'),
 ('c1700000-0000-4000-8000-000000000005'),
 ('c1700000-0000-4000-8000-000000000006');
insert into public.kr_profiles(user_id,account_type,display_name) values
 ('c1700000-0000-4000-8000-000000000001','person','Fiktiv test 1'),
 ('c1700000-0000-4000-8000-000000000002','person','Fiktiv test 2'),
 ('c1700000-0000-4000-8000-000000000003','company','Fiktiv test 3'),
 ('c1700000-0000-4000-8000-000000000004','company','Fiktiv test 4'),
 ('c1700000-0000-4000-8000-000000000005','company','Fiktiv test 5'),
 ('c1700000-0000-4000-8000-000000000006','company','Fiktiv test 6');
insert into public.kr_service_listings(id,user_id,company_name,cvr,industry,work_type,city,region,contact_email,phone,public_contact_consent) values
 ('c1710000-0000-4000-8000-000000000003','c1700000-0000-4000-8000-000000000003','Fiktiv forespørgsel 3','00001703','Tømrer','Test','Testby','Midtjylland','test@example.invalid','11111111',true),
 ('c1710000-0000-4000-8000-000000000004','c1700000-0000-4000-8000-000000000004','Fiktiv forespørgsel 4','00001704','Tømrer','Test','Testby','Midtjylland','test@example.invalid','11111111',true),
 ('c1710000-0000-4000-8000-000000000005','c1700000-0000-4000-8000-000000000005','Fiktiv forespørgsel 5','00001705','Tømrer','Test','Testby','Midtjylland','test@example.invalid','11111111',true),
 ('c1710000-0000-4000-8000-000000000006','c1700000-0000-4000-8000-000000000006','Fiktiv forespørgsel 6','00001706','Tømrer','Test','Testby','Midtjylland','test@example.invalid','11111111',true);
update public.kr_service_listings set approved=true where id in ('c1710000-0000-4000-8000-000000000003','c1710000-0000-4000-8000-000000000004','c1710000-0000-4000-8000-000000000005');
update public.kr_service_listings set subscription_until=now()-interval '1 hour' where id='c1710000-0000-4000-8000-000000000005';
set local role anon;
do $$begin
  begin perform public.kr_company_inquiries_v1(); raise exception 'anonymous RPC'; exception when insufficient_privilege then null; end;
  begin perform id from public.kr_direct_inquiries; raise exception 'anonymous inquiry access'; exception when insufficient_privilege then null; end;
  begin perform phone from public.kr_inquiry_contacts; raise exception 'anonymous contact access'; exception when insufficient_privilege then null; end;
  begin perform identity_version from public.kr_service_listings; raise exception 'anonymous identity token leak'; exception when insufficient_privilege then null; end;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c1700000-0000-4000-8000-000000000001',true);
do $$begin
  begin perform public.kr_create_inquiry_v1('c1720000-0000-4000-8000-000000000001','c1710000-0000-4000-8000-000000000003','Fiktiv terrasse','Fiktiv prøvebeskrivelse','Testby','11111111','test@example.invalid',false); raise exception 'no consent'; exception when invalid_parameter_value then null; end;
  begin perform public.kr_create_inquiry_v1('c1720000-0000-4000-8000-000000000002','c1710000-0000-4000-8000-000000000005','Fiktiv terrasse','Fiktiv prøvebeskrivelse','Testby','11111111','test@example.invalid',true); raise exception 'expired recipient'; exception when insufficient_privilege then null; end;
  begin perform public.kr_create_inquiry_v1('c1720000-0000-4000-8000-000000000003','c1710000-0000-4000-8000-000000000006','Fiktiv terrasse','Fiktiv prøvebeskrivelse','Testby','11111111','test@example.invalid',true); raise exception 'unapproved recipient'; exception when insufficient_privilege then null; end;
  perform public.kr_create_inquiry_v1('c1720000-0000-4000-8000-000000000001','c1710000-0000-4000-8000-000000000003','Fiktiv terrasse','Fiktiv prøvebeskrivelse','Testby','11111111','test@example.invalid',true);
  perform public.kr_create_inquiry_v1('c1720000-0000-4000-8000-000000000001','c1710000-0000-4000-8000-000000000003','Fiktiv terrasse','Fiktiv prøvebeskrivelse','Testby','11111111','test@example.invalid',true);
  begin perform public.kr_create_inquiry_v1('c1720000-0000-4000-8000-000000000001','c1710000-0000-4000-8000-000000000003','Anden fiktiv titel','Fiktiv prøvebeskrivelse','Testby','11111111','test@example.invalid',true); raise exception 'changed retry'; exception when invalid_parameter_value then null; end;
  if (select count(*) from public.kr_my_inquiries_v1() where id='c1720000-0000-4000-8000-000000000001' and recipient_name='Fiktiv forespørgsel 3' and status='open')<>1 then raise exception 'owner read/idempotency/recipient name'; end if;
  if public.kr_company_inquiry_count_v1()<>0 then raise exception 'private account company count'; end if;
  if public.kr_delete_closed_inquiry_v1('c1720000-0000-4000-8000-000000000001') then raise exception 'deleted open inquiry'; end if;
  begin update public.kr_direct_inquiries set listing_id='c1710000-0000-4000-8000-000000000004' where id='c1720000-0000-4000-8000-000000000001'; raise exception 'recipient tampering'; exception when insufficient_privilege then null; end;
  insert into public.kr_direct_inquiries(id,customer_id,listing_id,title,description,city,status,share_contact)
  values('c1720000-0000-4000-8000-000000000004',auth.uid(),'c1710000-0000-4000-8000-000000000003','Fiktiv kladde','Fiktiv testbeskrivelse','Testby','draft',true);
  begin update public.kr_direct_inquiries set status='open' where id='c1720000-0000-4000-8000-000000000004'; raise exception 'open missing contact'; exception when check_violation then null; end;
  if not public.kr_close_inquiry_v1('c1720000-0000-4000-8000-000000000004') or not public.kr_delete_closed_inquiry_v1('c1720000-0000-4000-8000-000000000004') then raise exception 'draft cleanup'; end if;
end$$;
select set_config('request.jwt.claim.sub','c1700000-0000-4000-8000-000000000002',true);
do $$begin
 if exists(select 1 from public.kr_direct_inquiries where id='c1720000-0000-4000-8000-000000000001') or exists(select 1 from public.kr_inquiry_contacts where inquiry_id='c1720000-0000-4000-8000-000000000001') then raise exception 'other private user leak'; end if;
 if public.kr_close_inquiry_v1('c1720000-0000-4000-8000-000000000001') then raise exception 'other private user close'; end if;
end$$;
select set_config('request.jwt.claim.sub','c1700000-0000-4000-8000-000000000004',true);
do $$begin
 if exists(select 1 from public.kr_direct_inquiries where id='c1720000-0000-4000-8000-000000000001') or exists(select 1 from public.kr_inquiry_contacts where inquiry_id='c1720000-0000-4000-8000-000000000001') or public.kr_company_inquiry_count_v1()<>0 then raise exception 'same branch wrong company leak'; end if;
 if exists(select 1 from public.kr_inquiry_contact_v1('c1720000-0000-4000-8000-000000000001')) then raise exception 'wrong company contact RPC'; end if;
end$$;
select set_config('request.jwt.claim.sub','c1700000-0000-4000-8000-000000000003',true);
do $$begin
 if not exists(select 1 from public.kr_company_inquiries_v1() where id='c1720000-0000-4000-8000-000000000001') or public.kr_company_inquiry_count_v1()<>1 then raise exception 'recipient missing inquiry/count'; end if;
 if (select phone from public.kr_inquiry_contact_v1('c1720000-0000-4000-8000-000000000001')) is distinct from '11111111' then raise exception 'recipient missing contact'; end if;
 if public.kr_close_inquiry_v1('c1720000-0000-4000-8000-000000000001') then raise exception 'company closes customer inquiry'; end if;
 begin perform public.kr_create_inquiry_v1('c1720000-0000-4000-8000-000000000005','c1710000-0000-4000-8000-000000000004','Fiktiv terrasse','Fiktiv prøvebeskrivelse','Testby','11111111','test@example.invalid',true); raise exception 'company creates customer inquiry'; exception when insufficient_privilege then null; end;
end$$;
reset role;
update public.kr_service_listings set subscription_until=now()-interval '1 hour' where id='c1710000-0000-4000-8000-000000000003';
set local role authenticated;
select set_config('request.jwt.claim.sub','c1700000-0000-4000-8000-000000000003',true);
do $$begin
 if public.kr_company_inquiry_count_v1()<>0 or exists(select 1 from public.kr_inquiry_contact_v1('c1720000-0000-4000-8000-000000000001')) then raise exception 'expired recipient access'; end if;
end$$;
reset role;
update public.kr_service_listings set subscription_until=now()+interval '1 day' where id='c1710000-0000-4000-8000-000000000003';
-- A change of verified branch requires new approval, and cannot reset the original trial.
set local role authenticated;
select set_config('request.jwt.claim.sub','c1700000-0000-4000-8000-000000000003',true);
do $$begin
 begin update public.kr_service_listings set identity_version=gen_random_uuid() where user_id=auth.uid(); raise exception 'self identity rotation'; exception when insufficient_privilege then null; end;
 update public.kr_service_listings set industry='VVS' where user_id=auth.uid();
 if exists(select 1 from public.kr_service_listings where user_id=auth.uid() and approved) or public.kr_company_inquiry_count_v1()<>0 then raise exception 'branch change self verification'; end if;
end$$;
reset role;
update public.kr_service_listings set approved=true where id='c1710000-0000-4000-8000-000000000003';
do $$begin
 if (select subscription_until from public.kr_service_listings where id='c1710000-0000-4000-8000-000000000003') is distinct from (select started_at+interval '336 hours' from kr_private.trial_history where cvr='00001703') then raise exception 'branch change trial extension'; end if;
end$$;
set local role authenticated;
select set_config('request.jwt.claim.sub','c1700000-0000-4000-8000-000000000003',true);
do $$begin
 if public.kr_company_inquiry_count_v1()<>1 then raise exception 'same entity direct consent lost after verified branch change'; end if;
 update public.kr_service_listings set cvr='00001709' where user_id=auth.uid();
 if exists(select 1 from public.kr_service_listings where user_id=auth.uid() and approved) then raise exception 'CVR change self verification'; end if;
end$$;
reset role;
update public.kr_service_listings set approved=true where id='c1710000-0000-4000-8000-000000000003';
set local role authenticated;
select set_config('request.jwt.claim.sub','c1700000-0000-4000-8000-000000000003',true);
do $$begin
 if public.kr_company_inquiry_count_v1()<>0 or exists(select 1 from public.kr_inquiry_contact_v1('c1720000-0000-4000-8000-000000000001')) then raise exception 'new legal entity inherits old contact'; end if;
 update public.kr_service_listings set cvr='00001703' where user_id=auth.uid();
end$$;
reset role;
update public.kr_service_listings set approved=true where id='c1710000-0000-4000-8000-000000000003';
set local role authenticated;
select set_config('request.jwt.claim.sub','c1700000-0000-4000-8000-000000000003',true);
do $$begin
 if public.kr_company_inquiry_count_v1()<>0 or exists(select 1 from public.kr_inquiry_contact_v1('c1720000-0000-4000-8000-000000000001')) then raise exception 'CVR toggling restores old contact'; end if;
end$$;

select set_config('request.jwt.claim.sub','c1700000-0000-4000-8000-000000000001',true);
do $$begin
 perform public.kr_create_inquiry_v1('c1720000-0000-4000-8000-000000000008','c1710000-0000-4000-8000-000000000003','Ny fiktiv forespørgsel','Ny fiktiv prøvebeskrivelse','Testby','11111111',null,true);
end$$;
select set_config('request.jwt.claim.sub','c1700000-0000-4000-8000-000000000003',true);
do $$begin
 if public.kr_company_inquiry_count_v1()<>1 or not exists(select 1 from public.kr_inquiry_contact_v1('c1720000-0000-4000-8000-000000000008')) then raise exception 'new consent to current identity missing'; end if;
end$$;
select set_config('request.jwt.claim.sub','c1700000-0000-4000-8000-000000000001',true);
do $$begin
 if not public.kr_close_inquiry_v1('c1720000-0000-4000-8000-000000000001') or not public.kr_close_inquiry_v1('c1720000-0000-4000-8000-000000000008') then raise exception 'close failed'; end if;
end$$;
select set_config('request.jwt.claim.sub','c1700000-0000-4000-8000-000000000003',true);
do $$begin
 if public.kr_company_inquiry_count_v1()<>0 or exists(select 1 from public.kr_inquiry_contacts where inquiry_id in ('c1720000-0000-4000-8000-000000000001','c1720000-0000-4000-8000-000000000008')) then raise exception 'closed inquiry leak'; end if;
end$$;
select set_config('request.jwt.claim.sub','c1700000-0000-4000-8000-000000000001',true);
do $$begin
 if not public.kr_delete_closed_inquiry_v1('c1720000-0000-4000-8000-000000000001') or not public.kr_delete_closed_inquiry_v1('c1720000-0000-4000-8000-000000000008') then raise exception 'delete failed'; end if;
end$$;
reset role;
do $$begin
 if exists(select 1 from public.kr_direct_inquiries where id in ('c1720000-0000-4000-8000-000000000001','c1720000-0000-4000-8000-000000000008')) or exists(select 1 from public.kr_inquiry_contacts where inquiry_id in ('c1720000-0000-4000-8000-000000000001','c1720000-0000-4000-8000-000000000008')) then raise exception 'delete cascade failed'; end if;
end$$;
rollback;
select 'PASS: direct inquiries, consent, idempotency, exact recipient, closed/expired access, verified branch and CVR boundaries, cascade, rollback' as result;
