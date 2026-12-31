-- Read-only pilot activity overview. Only aggregate counts; no contact data,
-- customer identity, proposal amounts/notes, messages, or billing records.
-- Same administrator membership and MFA gate as finance. No new table grants.
begin;
create function kr_operator_api.activity_summary() returns table(
 snapshot_at timestamptz,private_customers bigint,visible_companies bigint,
 open_invites bigint,activated_invites bigint,open_jobs bigint,jobs_without_quotes bigint,
 open_inquiries bigint,inquiries_without_quotes bigint,visible_quotes bigint,visible_threads bigint)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not kr_operator_api.is_operator() then
  raise exception using errcode='42501',message='Operator access required';
 end if;
 return query
 with active_jobs as materialized (
  select j.id from public.kr_jobs j join public.kr_profiles p on p.user_id=j.customer_id and p.account_type='person'
  where j.status='published' and j.share_phone_with_verified_companies
 ), active_inquiries as materialized (
  select i.id from public.kr_direct_inquiries i
  join public.kr_profiles p on p.user_id=i.customer_id and p.account_type='person'
  join public.kr_service_listings s on s.id=i.listing_id and s.identity_version=i.recipient_identity_version
  join public.kr_profiles c on c.user_id=s.user_id and c.account_type='company'
  where i.status='open' and i.share_contact and s.approved and s.public_contact_consent and s.subscription_until>now()
 ), active_quotes as materialized (
  select q.kind,q.source_id from kr_private.visible_company_quotes q
  where (q.kind='job' and exists(select 1 from active_jobs j where j.id=q.source_id))
     or (q.kind='inquiry' and exists(select 1 from active_inquiries i where i.id=q.source_id))
 )
 select statement_timestamp(),
  (select count(*) from public.kr_profiles p where p.account_type='person'),
  (select count(*) from public.kr_service_listings s where s.approved and s.public_contact_consent and s.subscription_until>now()),
  (select count(*) from kr_private.company_invites i where i.revoked_at is null and i.redeemed_at is null and i.expires_at>now()),
  (select count(*) from kr_private.company_invites i where i.redeemed_at is not null),
  (select count(*) from active_jobs),
  (select count(*) from active_jobs j where not exists(select 1 from active_quotes q where q.kind='job' and q.source_id=j.id)),
  (select count(*) from active_inquiries),
  (select count(*) from active_inquiries i where not exists(select 1 from active_quotes q where q.kind='inquiry' and q.source_id=i.id)),
  (select count(*) from active_quotes),
  (select count(*) from kr_private.visible_message_threads);
end $$;
revoke all on function kr_operator_api.activity_summary() from public,anon,authenticated,service_role;
grant execute on function kr_operator_api.activity_summary() to authenticated;

create function public.kr_operator_activity_v1() returns table(
 snapshot_at timestamptz,private_customers bigint,visible_companies bigint,
 open_invites bigint,activated_invites bigint,open_jobs bigint,jobs_without_quotes bigint,
 open_inquiries bigint,inquiries_without_quotes bigint,visible_quotes bigint,visible_threads bigint)
language sql stable security invoker set search_path='' as $$select * from kr_operator_api.activity_summary()$$;
revoke all on function public.kr_operator_activity_v1() from public,anon,authenticated,service_role;
grant execute on function public.kr_operator_activity_v1() to authenticated;
commit;
