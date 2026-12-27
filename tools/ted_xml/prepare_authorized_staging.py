"""One-time owner-authorized private staging transaction; never publishes.
No database client. SQL is one atomic DO statement; validate before use.
The full report, before-image and output SQL must remain private.
"""
from collections import Counter
import hashlib
import json
from prepare_staging_transaction import SQL_BODY, dollar_quote, envelope, require

EXPECTED_OPS = {"insert": 274, "update": 230, "suppress": 38}

def authorized_sql(manifest, *, dry_run, approval_digest):
    payload = json.dumps(manifest, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    require(hashlib.sha256(payload.encode()).hexdigest() == approval_digest,
            "Approved plan digest mismatch")
    require(Counter(op["kind"] for op in manifest["operations"]) == EXPECTED_OPS,
            "Unexpected one-time plan operation counts")
    body = SQL_BODY.replace("__PAYLOAD__", dollar_quote(payload, "kr_plan") + "::jsonb")
    body = body.replace("  present_hash text;", "  present_hash text;\n  protected_before text;\n  protected_after text;\n  untouched_before text;\n  untouched_after text;")
    body = body.replace("BEGIN\n  IF as_of", """BEGIN
  PERFORM set_config('TimeZone','UTC',true);
  PERFORM set_config('lock_timeout','5s',true);
  LOCK TABLE public.kr_ted_notices IN SHARE ROW EXCLUSIVE MODE;
  IF as_of""")
    body = body.replace("  SELECT count(*), count(DISTINCT ltrim(publication_number, '0')),", """
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE confrelid = 'public.kr_ted_notices'::regclass)
     OR EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated')) AS r(role)
                WHERE has_any_column_privilege(r.role,'public.kr_ted_notices','INSERT')
                   OR has_any_column_privilege(r.role,'public.kr_ted_notices','UPDATE')
                   OR has_table_privilege(r.role,'public.kr_ted_notices','DELETE'))
  THEN RAISE EXCEPTION 'Unexpected staging dependency or write grant'; END IF;
  SELECT md5(string_agg((to_jsonb(t)-ARRAY['deadlines','cpv_codes'])::text,'|' ORDER BY publication_number))
    INTO protected_before FROM public.kr_ted_notices t;
  SELECT md5(string_agg(to_jsonb(t)::text,'|' ORDER BY publication_number))
    INTO untouched_before FROM public.kr_ted_notices t
    WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(plan->'operations') a(e)
                      WHERE e->>'publication_number'=t.publication_number);
  SELECT count(*), count(DISTINCT ltrim(publication_number, '0')),""",1)
    body = body.replace("d <= as_of OR NOT isfinite(d)", "d <= clock_timestamp() OR NOT isfinite(d)")
    marker = "  RAISE NOTICE 'Rehearsed % inserts, % updates, % suppressions', inserts, updates, suppressions;"
    checks = """  SELECT md5(string_agg((to_jsonb(t)-ARRAY['deadlines','cpv_codes'])::text,'|' ORDER BY publication_number))
    INTO protected_after FROM public.kr_ted_notices t
    WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(plan->'operations') a(e)
                      WHERE e->'row'->>'publication_number'=t.publication_number);
  SELECT md5(string_agg(to_jsonb(t)::text,'|' ORDER BY publication_number))
    INTO untouched_after FROM public.kr_ted_notices t
    WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(plan->'operations') a(e)
                      WHERE coalesce(e->>'publication_number',e->'row'->>'publication_number')=t.publication_number);
  IF protected_after IS DISTINCT FROM protected_before OR untouched_after IS DISTINCT FROM untouched_before
     OR inserts<>274 OR updates<>230 OR suppressions<>38 THEN
    RAISE EXCEPTION 'Protected metadata or operation count changed';
  END IF;
"""
    require(body.count(marker)==1, "SQL template changed")
    result = ("  RAISE EXCEPTION 'KUNDERADAR_DRY_RUN_OK_542_ROLLED_BACK';"
              if dry_run else "  RAISE NOTICE 'KUNDERADAR_COMMIT_OK_542';")
    body = body.replace(marker, checks + result)
    return "DO " + dollar_quote(body, "kr_body") + ";\n"

def undo_sql(manifest, *, after_fingerprint):
    """Undo only the precise batch and only when full after-state matches."""
    require(isinstance(after_fingerprint,str) and len(after_fingerprint)==32
            and all(c in '0123456789abcdef' for c in after_fingerprint), "Invalid after hash")
    compact = [{"kind":op["kind"],"id":op["row"]["publication_number"] if op["kind"]=="insert" else op["publication_number"],
                **({"expected":op["expected"]} if op["kind"]!="insert" else {})}
               for op in manifest["operations"]]
    undo = {"after":after_fingerprint,"before":manifest["expectedFingerprint"],
            "count":manifest["expectedCount"],"ops":compact}
    payload = dollar_quote(json.dumps(undo,separators=(",",":"),ensure_ascii=False), "kr_undo")
    body = """
DECLARE p jsonb := __PAYLOAD__::jsonb; op jsonb; h text; n bigint;
  prior public.kr_ted_notices%ROWTYPE; affected int;
BEGIN
  PERFORM set_config('TimeZone','UTC',true);
  PERFORM set_config('lock_timeout','5s',true);
  LOCK TABLE public.kr_ted_notices IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.kr_ted_notices'::regclass AND NOT tgisinternal AND tgenabled<>'D')
     OR EXISTS (SELECT 1 FROM pg_constraint WHERE confrelid='public.kr_ted_notices'::regclass)
  THEN RAISE EXCEPTION 'Unexpected trigger or dependency'; END IF;
  SELECT count(*),md5(string_agg(to_jsonb(t)::text,'|' ORDER BY publication_number)) INTO n,h FROM public.kr_ted_notices t;
  IF h IS DISTINCT FROM p->>'after' OR n<>(p->>'count')::bigint+274 THEN RAISE EXCEPTION 'After-state changed; manual recovery required'; END IF;
  FOR op IN SELECT value FROM jsonb_array_elements(p->'ops') LOOP
    IF op->>'kind'='insert' THEN
      DELETE FROM public.kr_ted_notices WHERE publication_number=op->>'id' AND review_status='pending';
    ELSE
      SELECT * INTO prior FROM jsonb_populate_record(NULL::public.kr_ted_notices,op->'expected');
      UPDATE public.kr_ted_notices SET deadlines=prior.deadlines,cpv_codes=prior.cpv_codes
        WHERE publication_number=op->>'id' AND review_status='pending';
    END IF;
    GET DIAGNOSTICS affected=ROW_COUNT;
    IF affected<>1 THEN RAISE EXCEPTION 'Recovery affected unexpected row count'; END IF;
  END LOOP;
  SELECT count(*),md5(string_agg(to_jsonb(t)::text,'|' ORDER BY publication_number)) INTO n,h FROM public.kr_ted_notices t;
  IF h IS DISTINCT FROM p->>'before' OR n<>(p->>'count')::bigint THEN RAISE EXCEPTION 'Recovery fingerprint mismatch'; END IF;
END
""".replace("__PAYLOAD__",payload)
    return "DO "+dollar_quote(body,"kr_restore")+";\n"
