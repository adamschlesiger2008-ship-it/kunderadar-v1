"""Generate an offline eForms-only staging rehearsal which ALWAYS rolls back.

No database client, network access or commit mode. Run generated SQL only in
an isolated test database. A real staging write requires separate approval.
"""
import argparse
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo
import json
from pathlib import Path
import re

KEY = re.compile(r"[0-9]{1,8}-[0-9]{4}\Z")
CPV = re.compile(r"[0-9]{8}\Z")
EXPECTED = {"publication_number", "first_seen_at", "last_seen_at",
            "review_status", "deadlines", "cpv_codes"}
INSERT = {"publication_number", "title", "publication_date", "cpv_codes",
          "deadlines", "source_url", "raw_notice", "last_seen_at", "review_status"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def instant(value):
    dt = datetime.fromisoformat(value)
    require(dt.tzinfo is not None, "Timestamp needs timezone")
    return dt


def key(value):
    require(isinstance(value, str) and KEY.fullmatch(value), "Invalid publication ID")
    normalized = value.lstrip("0")
    require(not normalized.startswith("-"), "Invalid publication ID")
    return normalized


def unique_ids(values):
    result = [key(value) for value in values]
    require(len(result) == len(set(result)), "Duplicate normalized IDs")
    return set(result)


def cpvs(values):
    require(isinstance(values, list) and all(isinstance(v, str) and CPV.fullmatch(v)
                                            for v in values), "Invalid CPV")


def deadlines(values, as_of=None):
    require(isinstance(values, list), "Invalid deadline array")
    times = [instant(v) for v in values]
    if as_of is not None:
        require(bool(times) and all(t > as_of for t in times), "Non-future or empty deadline")


def envelope(report, count, fingerprint, now=None):
    """Validate report scope; return a data-only envelope for the SQL template."""
    now = now or datetime.now(timezone.utc)
    require(isinstance(count, int) and not isinstance(count, bool) and count > 0,
            "Expected staging count required")
    require(isinstance(fingerprint, str) and re.fullmatch(r"[a-f0-9]{32}", fingerprint),
            "Expected complete-table fingerprint required")
    as_of = instant(report["asOf"])
    plan = report["writePlan"]
    expires = instant(plan["validUntil"])
    require(as_of <= now < expires <= as_of + timedelta(hours=26), "Stale or future plan")
    coverage = report["coverage"]
    review = report["eformsReview"]
    require(not coverage["unresolvedXml"] and not coverage["incompleteCohorts"]
            and not report["duplicates"], "Unresolved XML or incomplete evidence")
    legacy = unique_ids(x["id"] for x in coverage["legacyManualReview"])
    require(unique_ids(x["id"] for x in coverage["missing"]) == legacy
            and coverage["parsed"] + len(legacy) == coverage["expected"],
            "Incomplete XML classification")
    require(review["readyForManualReview"] is True and not review["blockers"]
            and review["productionReady"] is False, "Manual eForms gate not ready")
    require(plan["applied"] is False and not plan["visibility"], "Not an internal-only plan")
    # The only accepted exception is the deliberately quarantined legacy cohort.
    require(plan["releaseReady"] is False and bool(legacy)
            and plan["blockers"] == ["unavailable or invalid XML"],
            "Unexpected full-plan release state or blocker")
    candidates = unique_ids(review["candidateIds"])
    require(candidates <= unique_ids(x["id"] for x in report["candidates"]),
            "Review IDs not present in the candidate report")
    suppressed = unique_ids(report["suppressed"])
    require(not (legacy & (candidates | suppressed)), "Legacy ID in eForms scope")
    operations = plan["operations"]
    require(isinstance(operations, list) and 0 < len(operations) <= 5000,
            "Empty or oversized operation set")
    op_ids = []
    for op in operations:
        kind = op["kind"]
        if kind == "insert":
            require(set(op) == {"kind", "row"}, "Invalid insert shape")
            row = op["row"]
            require(set(row) == INSERT, "Invalid inserted row fields")
            ident = key(row["publication_number"])
            require(ident == row["publication_number"] and ident in candidates,
                    "Insert outside modern candidate scope")
            require(row["review_status"] == "pending", "Insert must remain pending")
            require(instant(row["last_seen_at"]) == as_of, "Insert timestamp does not match snapshot")
            require(row["source_url"] == "https://ted.europa.eu/da/notice/-/detail/" + ident,
                    "Unexpected notice URL")
            require(row["title"] is None or isinstance(row["title"], str), "Invalid title")
            require(isinstance(row["raw_notice"], dict) and
                    key(row["raw_notice"].get("publication-number")) == ident,
                    "Invalid raw notice identity")
            require(date.fromisoformat(row["publication_date"]) <=
                    as_of.astimezone(ZoneInfo("Europe/Copenhagen")).date(),
                    "Future publication date")
            cpvs(row["cpv_codes"])
            deadlines(row["deadlines"], as_of)
        elif kind in ("update", "suppress"):
            require(set(op) == {"kind", "publication_number", "expected", "patch"},
                    "Invalid mutation shape")
            ident = key(op["publication_number"])
            expected, patch = op["expected"], op["patch"]
            require(set(expected) == EXPECTED and
                    expected["publication_number"] == op["publication_number"],
                    "Expected row identity mismatch")
            require(expected["review_status"] == "pending", "Only pending rows may be changed")
            instant(expected["first_seen_at"])
            instant(expected["last_seen_at"])
            deadlines(expected["deadlines"])
            cpvs(expected["cpv_codes"])
            if kind == "update":
                require(ident in candidates and set(patch) == {"deadlines", "cpv_codes"},
                        "Update outside modern scope or invalid patch")
                deadlines(patch["deadlines"], as_of)
                cpvs(patch["cpv_codes"])
            else:
                require(ident in suppressed and patch == {"deadlines": []},
                        "Suppress outside correction scope or invalid patch")
        else:
            raise ValueError("Unsupported operation")
        require(ident not in legacy, "Legacy operation is prohibited")
        op_ids.append(ident)
    unique_ids(op_ids)
    return {
        "asOf": report["asOf"], "validUntil": plan["validUntil"],
        "expectedCount": count, "expectedFingerprint": fingerprint,
        "candidateIds": sorted(candidates), "suppressedIds": sorted(suppressed),
        "legacyIds": sorted(legacy), "operations": operations,
    }


SQL_BODY = r"""
DECLARE
  plan jsonb := __PAYLOAD__;
  op jsonb;
  kind text;
  ident text;
  norm text;
  expected public.kr_ted_notices%ROWTYPE;
  actual public.kr_ted_notices%ROWTYPE;
  newrow public.kr_ted_notices%ROWTYPE;
  patched public.kr_ted_notices%ROWTYPE;
  present_count bigint;
  normalized_count bigint;
  present_hash text;
  op_count bigint;
  distinct_count bigint;
  affected integer;
  inserts integer := 0;
  updates integer := 0;
  suppressions integer := 0;
  as_of timestamptz := (plan->>'asOf')::timestamptz;
  expires timestamptz := (plan->>'validUntil')::timestamptz;
BEGIN
  IF as_of > clock_timestamp() OR expires <= clock_timestamp()
     OR expires > as_of + interval '26 hours' THEN
    RAISE EXCEPTION 'Stale or future staging plan';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class
          WHERE oid = 'public.kr_ted_notices'::regclass)
     OR has_any_column_privilege('anon', 'public.kr_ted_notices', 'SELECT')
     OR has_any_column_privilege('authenticated', 'public.kr_ted_notices', 'SELECT') THEN
    RAISE EXCEPTION 'Staging is not private';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger
             WHERE tgrelid = 'public.kr_ted_notices'::regclass
             AND NOT tgisinternal AND tgenabled <> 'D') THEN
    RAISE EXCEPTION 'Unexpected enabled staging trigger';
  END IF;
  SELECT count(*), count(DISTINCT ltrim(publication_number, '0')),
         md5(string_agg(to_jsonb(t)::text, '|' ORDER BY publication_number))
    INTO present_count, normalized_count, present_hash
    FROM public.kr_ted_notices t;
  IF present_count <> (plan->>'expectedCount')::bigint
     OR present_hash IS DISTINCT FROM plan->>'expectedFingerprint'
     OR normalized_count <> present_count THEN
    RAISE EXCEPTION 'Staging baseline changed or contains normalized duplicates';
  END IF;
  IF EXISTS (SELECT 1 FROM public.kr_ted_notices WHERE review_status <> 'pending') THEN
    RAISE EXCEPTION 'Rehearsal requires a fully pending staging table';
  END IF;
  SELECT count(*), count(DISTINCT ltrim(coalesce(e->>'publication_number',
                                              e->'row'->>'publication_number'), '0'))
    INTO op_count, distinct_count FROM jsonb_array_elements(plan->'operations') a(e);
  IF op_count < 1 OR op_count > 5000 OR op_count <> distinct_count THEN
    RAISE EXCEPTION 'Malformed or duplicate operations';
  END IF;
  FOR op IN SELECT value FROM jsonb_array_elements(plan->'operations') LOOP
    kind := op->>'kind';
    ident := coalesce(op->>'publication_number', op->'row'->>'publication_number');
    norm := ltrim(ident, '0');
    IF ident !~ '^[0-9]{1,8}-[0-9]{4}$' OR norm !~ '^[1-9][0-9]*-[0-9]{4}$'
       OR (plan->'legacyIds') ? norm THEN
      RAISE EXCEPTION 'Invalid or legacy publication';
    END IF;
    IF kind = 'insert' THEN
      IF NOT ((plan->'candidateIds') ? norm) OR ident <> norm
         OR NOT ((op->'row') ?& ARRAY['publication_number','title','publication_date',
             'cpv_codes','deadlines','source_url','raw_notice','last_seen_at','review_status'])
         OR ((op->'row') - ARRAY['publication_number','title','publication_date',
             'cpv_codes','deadlines','source_url','raw_notice','last_seen_at','review_status']) <> '{}'::jsonb
         OR EXISTS (SELECT 1 FROM public.kr_ted_notices WHERE ltrim(publication_number,'0') = norm) THEN
        RAISE EXCEPTION 'Insert scope, shape or identity mismatch';
      END IF;
      SELECT * INTO newrow FROM jsonb_populate_record(NULL::public.kr_ted_notices, op->'row');
      IF newrow.review_status IS DISTINCT FROM 'pending'
         OR newrow.last_seen_at IS DISTINCT FROM as_of
         OR newrow.source_url IS DISTINCT FROM 'https://ted.europa.eu/da/notice/-/detail/' || norm
         OR newrow.publication_date IS NULL
         OR newrow.publication_date > (as_of AT TIME ZONE 'Europe/Copenhagen')::date
         OR jsonb_typeof(newrow.raw_notice) IS DISTINCT FROM 'object'
         OR ltrim(newrow.raw_notice->>'publication-number','0') IS DISTINCT FROM norm
         OR newrow.cpv_codes IS NULL OR EXISTS (SELECT 1 FROM unnest(newrow.cpv_codes) AS c
                                               WHERE c IS NULL OR c !~ '^[0-9]{8}$')
         OR coalesce(cardinality(newrow.deadlines),0) = 0
         OR EXISTS (SELECT 1 FROM unnest(newrow.deadlines) AS d WHERE d IS NULL OR d <= as_of OR NOT isfinite(d)) THEN
        RAISE EXCEPTION 'Invalid new staging row';
      END IF;
      INSERT INTO public.kr_ted_notices
        (publication_number,title,publication_date,cpv_codes,deadlines,source_url,raw_notice,last_seen_at,review_status)
      VALUES (newrow.publication_number,newrow.title,newrow.publication_date,newrow.cpv_codes,newrow.deadlines,
              newrow.source_url,newrow.raw_notice,newrow.last_seen_at,'pending');
      GET DIAGNOSTICS affected = ROW_COUNT;
      inserts := inserts + affected;
    ELSIF kind IN ('update','suppress') THEN
      SELECT * INTO expected FROM jsonb_populate_record(NULL::public.kr_ted_notices, op->'expected');
      SELECT * INTO actual FROM public.kr_ted_notices WHERE publication_number = ident;
      IF NOT FOUND OR expected.publication_number IS DISTINCT FROM ident
         OR actual.review_status IS DISTINCT FROM 'pending'
         OR ROW(actual.publication_number,actual.first_seen_at,actual.last_seen_at,actual.review_status,
                actual.deadlines,actual.cpv_codes)
            IS DISTINCT FROM
            ROW(expected.publication_number,expected.first_seen_at,expected.last_seen_at,expected.review_status,
                expected.deadlines,expected.cpv_codes) THEN
        RAISE EXCEPTION 'Expected staging row no longer matches';
      END IF;
      SELECT * INTO patched FROM jsonb_populate_record(NULL::public.kr_ted_notices, op->'patch');
      IF kind = 'update' THEN
        IF NOT ((plan->'candidateIds') ? norm)
           OR NOT ((op->'patch') ?& ARRAY['deadlines','cpv_codes'])
           OR ((op->'patch') - ARRAY['deadlines','cpv_codes']) <> '{}'::jsonb
           OR patched.cpv_codes IS NULL OR EXISTS (SELECT 1 FROM unnest(patched.cpv_codes) AS c
                                                 WHERE c IS NULL OR c !~ '^[0-9]{8}$')
           OR coalesce(cardinality(patched.deadlines),0) = 0
           OR EXISTS (SELECT 1 FROM unnest(patched.deadlines) AS d WHERE d IS NULL OR d <= as_of OR NOT isfinite(d)) THEN
          RAISE EXCEPTION 'Invalid update scope or patch';
        END IF;
        UPDATE public.kr_ted_notices SET deadlines=patched.deadlines, cpv_codes=patched.cpv_codes
          WHERE publication_number=ident;
        GET DIAGNOSTICS affected = ROW_COUNT;
        updates := updates + affected;
      ELSE
        IF NOT ((plan->'suppressedIds') ? norm)
           OR op->'patch' IS DISTINCT FROM '{"deadlines":[]}'::jsonb THEN
          RAISE EXCEPTION 'Invalid suppression scope or patch';
        END IF;
        UPDATE public.kr_ted_notices SET deadlines=ARRAY[]::timestamptz[]
          WHERE publication_number=ident;
        GET DIAGNOSTICS affected = ROW_COUNT;
        suppressions := suppressions + affected;
      END IF;
    ELSE
      RAISE EXCEPTION 'Unsupported staging operation';
    END IF;
    IF affected <> 1 THEN RAISE EXCEPTION 'Unexpected affected row count'; END IF;
  END LOOP;
  SELECT count(*), count(DISTINCT ltrim(publication_number,'0'))
    INTO present_count, normalized_count FROM public.kr_ted_notices;
  IF present_count <> (plan->>'expectedCount')::bigint + inserts
     OR normalized_count <> present_count
     OR inserts + updates + suppressions <> op_count
     OR EXISTS (SELECT 1 FROM public.kr_ted_notices WHERE review_status <> 'pending') THEN
    RAISE EXCEPTION 'Staging postcondition failed';
  END IF;
  RAISE NOTICE 'Rehearsed % inserts, % updates, % suppressions', inserts, updates, suppressions;
END
"""


def dollar_quote(value, label):
    tag = f"${label}$"
    while tag in value:
        label += "_"
        tag = f"${label}$"
    return tag + value + tag


def rehearsal_sql(manifest):
    payload = json.dumps(manifest, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    body = SQL_BODY.replace("__PAYLOAD__", dollar_quote(payload, "kr_plan") + "::jsonb")
    return ("-- OFFLINE REHEARSAL ONLY. Never run against production.\n"
            "BEGIN;\nSET LOCAL TIME ZONE 'UTC';\n"
            "SET LOCAL lock_timeout = '5s';\nSET LOCAL statement_timeout = '60s';\n"
            "LOCK TABLE public.kr_ted_notices IN SHARE ROW EXCLUSIVE MODE;\n"
            "DO " + dollar_quote(body, "kr_body") + ";\n"
            "SELECT count(*) AS rehearsed_rows, count(*) FILTER (WHERE review_status = 'pending') AS pending_rows "
            "FROM public.kr_ted_notices;\nROLLBACK;\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    parser.add_argument("--expected-count", type=int, required=True)
    parser.add_argument("--expected-fingerprint", required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    report = json.loads(args.report.read_text())
    manifest = envelope(report, args.expected_count, args.expected_fingerprint)
    # Exclusive creation; no accidental overwrite of an approved rehearsal.
    with args.output.open("x", encoding="utf-8") as file:
        args.output.chmod(0o600)
        file.write(rehearsal_sql(manifest))
    print(f"Prepared {len(manifest['operations'])} operations; always ROLLBACK.")


if __name__ == "__main__":
    main()
