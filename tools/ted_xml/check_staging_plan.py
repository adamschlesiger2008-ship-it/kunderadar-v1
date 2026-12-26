"""Generate one read-only PostgreSQL validation query from a local batch report."""
import argparse
import json
from pathlib import Path


def validation_query(operations):
    # Only the object shape of raw_notice is constrained. Leave TED source data out
    # of the SQL sent for validation, while keeping the final row shape in the plan.
    rows = []
    for operation in operations:
        operation = dict(operation)
        if "row" in operation:
            row = dict(operation["row"])
            if not isinstance(row.get("raw_notice"), dict):
                raise ValueError("Invalid raw_notice")
            row["raw_notice"] = {"publication-number": row["publication_number"]}
            operation["row"] = row
        rows.append(operation)
    data = json.dumps(rows, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    delimiter = "$ted_plan$"
    while delimiter in data:
        delimiter = delimiter[:-1] + "x$"
    return f"""with operations as (
  select e, coalesce(e->>'publication_number', e->'row'->>'publication_number') as id
  from jsonb_array_elements({delimiter}{data}{delimiter}::jsonb) d(e)
), validated as (
  select e->>'kind' as kind, id,
    (n).publication_number = (x).publication_number
      and (n).first_seen_at = (x).first_seen_at
      and (n).last_seen_at = (x).last_seen_at
      and (n).review_status = (x).review_status
      and (n).deadlines = (x).deadlines
      and (n).cpv_codes = (x).cpv_codes as matches_baseline,
    case e->>'kind'
      when 'insert' then
        (i).publication_number ~ '^[1-9][0-9]*-[0-9]{{4}}$'
        and (i).publication_date is not null
        and (i).last_seen_at is not null
        and (i).source_url = 'https://ted.europa.eu/da/notice/-/detail/' || id
        and jsonb_typeof((i).raw_notice) = 'object'
        and (i).review_status = 'pending'
        and cardinality((i).deadlines) > 0
        and (i).cpv_codes is not null
        and not exists (
          select 1 from public.kr_ted_notices old
          where ltrim(old.publication_number, '0') = id
        )
      when 'update' then
        cardinality((p).deadlines) > 0 and (p).cpv_codes is not null
        and (e->'patch') - 'deadlines' - 'cpv_codes' = '{{}}'
      when 'suppress' then
        cardinality((p).deadlines) = 0 and (e->'patch') - 'deadlines' = '{{}}'
      else false
    end as valid_shape
  from operations
  left join lateral jsonb_populate_record(null::public.kr_ted_notices, e->'row') i on true
  left join lateral jsonb_populate_record(null::public.kr_ted_notices, e->'patch') p on true
  left join lateral jsonb_populate_record(null::public.kr_ted_notices, e->'expected') x on true
  left join public.kr_ted_notices n on n.publication_number = id
)
select count(*) as checked,
       count(*) filter (where valid_shape and (kind = 'insert' or matches_baseline)) as valid,
       count(*) - count(distinct ltrim(id, '0')) as duplicate_keys
from validated;
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    args = parser.parse_args()
    plan = json.loads(args.report.read_text())["writePlan"]
    print(validation_query(plan["operations"]), end="")


if __name__ == "__main__":
    main()
