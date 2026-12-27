-- DRAFT ONLY. Not a migration, no production application or customer grants.
-- Run only against an isolated test database with the existing staging contract.
BEGIN;
CREATE SCHEMA kr_pilot_private;
REVOKE ALL ON SCHEMA kr_pilot_private FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA kr_pilot_private TO authenticated;

CREATE TABLE kr_pilot_private.access_grants (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  granted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  CHECK (expires_at > granted_at AND expires_at <= granted_at + interval '14 days')
);
CREATE TABLE kr_pilot_private.snapshots (
  id uuid PRIMARY KEY,
  as_of timestamptz NOT NULL,
  valid_until timestamptz NOT NULL,
  approved_at timestamptz NOT NULL,
  active boolean NOT NULL DEFAULT false,
  CHECK (valid_until > as_of AND valid_until <= as_of + interval '26 hours'),
  CHECK (approved_at >= as_of AND approved_at < valid_until)
);
CREATE UNIQUE INDEX kr_pilot_one_active ON kr_pilot_private.snapshots ((active)) WHERE active;

CREATE TABLE public.kr_pilot_opportunities (
  snapshot_id uuid NOT NULL REFERENCES kr_pilot_private.snapshots(id) ON DELETE CASCADE,
  snapshot_as_of timestamptz NOT NULL,
  snapshot_valid_until timestamptz NOT NULL,
  CHECK (snapshot_valid_until > snapshot_as_of AND snapshot_valid_until <= snapshot_as_of + interval '26 hours'),
  publication_number text NOT NULL CHECK (publication_number ~ '^[1-9][0-9]{0,7}-[0-9]{4}$'),
  staging_key text NOT NULL CHECK (staging_key ~ '^[0-9]{1,8}-[0-9]{4}$' AND ltrim(staging_key,'0') = publication_number),
  staging_fingerprint text NOT NULL CHECK (staging_fingerprint ~ '^[0-9a-f]{32}$'),
  lot_id text NOT NULL CHECK (lot_id ~ '^LOT-[0-9]{4}$'),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 500),
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 25000),
  issuer text NOT NULL CHECK (length(btrim(issuer)) BETWEEN 1 AND 500),
  category text NOT NULL CHECK (length(btrim(category)) BETWEEN 1 AND 100),
  region text NOT NULL CHECK (region IN ('Hovedstaden','Sjælland','Syddanmark','Midtjylland','Nordjylland')),
  main_cpv text NOT NULL CHECK (main_cpv ~ '^[0-9]{8}$'),
  published_at date NOT NULL,
  deadline_at timestamptz NOT NULL CHECK (isfinite(deadline_at)),
  source_url text NOT NULL CHECK (source_url = 'https://ted.europa.eu/da/notice/-/detail/' || publication_number),
  PRIMARY KEY(snapshot_id, publication_number)
);

ALTER TABLE kr_pilot_private.access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE kr_pilot_private.snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kr_pilot_opportunities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON kr_pilot_private.access_grants, kr_pilot_private.snapshots, public.kr_pilot_opportunities FROM PUBLIC, anon, authenticated, service_role;
-- Deliberately no client write grant and no client direct private-table access.
GRANT SELECT (snapshot_id, snapshot_as_of, snapshot_valid_until, publication_number, lot_id, title, description, issuer, category, region, main_cpv, published_at, deadline_at, source_url)
  ON public.kr_pilot_opportunities TO authenticated;

-- Private security definer is necessary to compare private tables and auth.sessions
-- without granting callers or service_role access to those tables. It exposes only
-- a boolean for the actual caller and a real approved feed row. No SQL construction.
CREATE FUNCTION kr_pilot_private.can_read(p_snapshot uuid, p_publication text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
SET TimeZone = 'UTC'
AS $fn$
  SELECT EXISTS (
    SELECT 1
      FROM kr_pilot_private.access_grants g
      JOIN auth.users u ON u.id = g.user_id
      JOIN auth.sessions s ON s.user_id = u.id
      JOIN kr_pilot_private.snapshots snap ON snap.id = p_snapshot
      JOIN public.kr_pilot_opportunities o ON o.snapshot_id = snap.id AND o.publication_number = p_publication
      JOIN public.kr_ted_notices t ON t.publication_number = o.staging_key
     WHERE g.user_id = (SELECT auth.uid())
       AND g.enabled AND g.granted_at <= statement_timestamp() AND g.expires_at > statement_timestamp()
       AND u.email_confirmed_at IS NOT NULL AND u.is_anonymous IS FALSE AND u.deleted_at IS NULL
       AND (u.banned_until IS NULL OR u.banned_until <= statement_timestamp())
       AND s.id::text = (SELECT auth.jwt() ->> 'session_id')
       AND (s.not_after IS NULL OR s.not_after > statement_timestamp())
       AND snap.active AND snap.as_of <= snap.approved_at AND snap.approved_at <= statement_timestamp()
       AND snap.valid_until > statement_timestamp()
       AND o.snapshot_as_of = snap.as_of AND o.snapshot_valid_until = snap.valid_until
       AND o.deadline_at > statement_timestamp()
       AND o.published_at <= (snap.as_of AT TIME ZONE 'Europe/Copenhagen')::date
       AND t.review_status = 'verified'
       AND t.source_url = o.source_url AND t.publication_date = o.published_at
       AND cardinality(t.deadlines) = 1 AND o.deadline_at = ANY(t.deadlines)
       AND o.main_cpv = ANY(t.cpv_codes)
       AND md5(to_jsonb(t)::text) = o.staging_fingerprint
  );
$fn$;
REVOKE ALL ON FUNCTION kr_pilot_private.can_read(uuid,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION kr_pilot_private.can_read(uuid,text) TO authenticated;
CREATE POLICY kr_pilot_only_approved ON public.kr_pilot_opportunities
  FOR SELECT TO authenticated
  USING (kr_pilot_private.can_read(snapshot_id,publication_number));
COMMIT;
