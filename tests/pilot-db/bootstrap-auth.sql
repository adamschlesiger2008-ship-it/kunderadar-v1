-- Disposable CI database only. Provision the service API role only in the CI server.
create role service_role nologin bypassrls;
create schema auth;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_app_meta_data jsonb default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon,authenticated;
grant execute on function auth.uid() to anon,authenticated;
-- Test-only managed-Auth fixtures. No TOTP secrets needed to exercise AAL guards.
create table auth.mfa_factors(id uuid primary key,user_id uuid not null references auth.users(id) on delete cascade,factor_type text not null,status text not null);
create function auth.jwt() returns jsonb language sql stable
as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
grant execute on function auth.jwt() to anon,authenticated;
