import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const pythonDir = fileURLToPath(new URL("../", import.meta.url));
const schema = `
SET TIME ZONE 'UTC';
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE TABLE public.kr_ted_notices (
  publication_number text PRIMARY KEY CHECK (publication_number ~ '^[0-9]+-[0-9]{4}$'),
  title text,
  publication_date date NOT NULL,
  cpv_codes text[] NOT NULL DEFAULT '{}',
  deadlines timestamptz[] NOT NULL DEFAULT '{}',
  source_url text NOT NULL,
  raw_notice jsonb NOT NULL CHECK (jsonb_typeof(raw_notice) = 'object'),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  review_status text NOT NULL DEFAULT 'pending'
    CHECK (review_status IN ('pending','verified','excluded'))
);
ALTER TABLE public.kr_ted_notices ENABLE ROW LEVEL SECURITY;
`;

function sqlFromReport(report, count, fingerprint) {
  const script = [
    "import json,sys",
    "from prepare_staging_transaction import envelope,rehearsal_sql",
    "x=json.load(sys.stdin)",
    "print(rehearsal_sql(envelope(x['report'],x['count'],x['fingerprint'])),end='')",
  ].join("\n");
  const res = spawnSync("python3", ["-c", script], {
    cwd: pythonDir, input: JSON.stringify({ report, count, fingerprint }),
    encoding: "utf8", maxBuffer: 16 * 1024 * 1024,
  });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /ROLLBACK;\s*$/);
  return res.stdout;
}

async function setup(rows) {
  const db = new PGlite();
  await db.exec(schema);
  await db.query(
    "INSERT INTO public.kr_ted_notices SELECT * FROM jsonb_populate_recordset(NULL::public.kr_ted_notices,$1::jsonb)",
    [JSON.stringify(rows)],
  );
  return db;
}

async function fingerprint(db) {
  return (await db.query("SELECT md5(string_agg(to_jsonb(t)::text,'|' ORDER BY publication_number)) AS fingerprint FROM public.kr_ted_notices t")).rows[0].fingerprint;
}
async function records(db) {
  return (await db.query("SELECT to_jsonb(t) AS row FROM public.kr_ted_notices t ORDER BY publication_number")).rows.map(x => x.row);
}
const byId = rows => new Map(rows.map(row => [row.publication_number, row]));
const times = values => values.map(value => Date.parse(value));
const withoutCommit = sql => {
  assert.match(sql, /ROLLBACK;\s*$/);
  return sql.replace(/ROLLBACK;\s*$/, "");
};

function fixture() {
  const now = new Date();
  const stamp = now.toISOString();
  const future = new Date(now.getTime() + 7 * 86400000).toISOString();
  const next = new Date(now.getTime() + 8 * 86400000).toISOString();
  const row = id => ({
    publication_number: id, title: "seed " + id, publication_date: "2026-01-01",
    cpv_codes: ["72000000"], deadlines: [future],
    source_url: "https://ted.europa.eu/da/notice/-/detail/" + id,
    raw_notice: { protected: true }, first_seen_at: stamp, last_seen_at: stamp,
    review_status: "pending",
  });
  const seed = [row("00123-2026"), row("124-2026"), row("00125-2026")];
  const expected = ({ publication_number, first_seen_at, last_seen_at, review_status, deadlines, cpv_codes }) =>
    ({ publication_number, first_seen_at, last_seen_at, review_status, deadlines, cpv_codes });
  const inserted = { ...row("126-2026"), title: "new $kr_body$ and $kr_plan$",
    cpv_codes: ["45000000"], raw_notice: { public: "notice", "publication-number": "126-2026" } };
  delete inserted.first_seen_at;
  const report = {
    asOf: stamp,
    coverage: { expected: 4, parsed: 3, missing: [{ id: "99-2020" }],
      legacyManualReview: [{ id: "99-2020" }], unresolvedXml: [], incompleteCohorts: [] },
    duplicates: [],
    candidates: [{ id: "123-2026" }, { id: "126-2026" }],
    suppressed: ["124-2026"],
    eformsReview: { readyForManualReview: true, productionReady: false, blockers: [],
      candidateIds: ["123-2026", "126-2026"] },
    writePlan: { applied: false, validUntil: new Date(now.getTime() + 86400000).toISOString(),
      releaseReady: false, blockers: ["unavailable or invalid XML"], visibility: [],
      operations: [
        { kind: "insert", row: inserted },
        { kind: "update", publication_number: "00123-2026", expected: expected(seed[0]),
          patch: { deadlines: [next], cpv_codes: ["71000000"] } },
        { kind: "suppress", publication_number: "124-2026", expected: expected(seed[1]),
          patch: { deadlines: [] } },
      ] },
  };
  return { seed, report, next };
}

test("all three operations in one transaction, untouched metadata, complete rollback", async () => {
  const { seed, report, next } = fixture();
  const db = await setup(seed);
  try {
    const before = await records(db); const hash = await fingerprint(db);
    const sql = sqlFromReport(report, seed.length, hash);
    await db.exec(withoutCommit(sql));
    const after = byId(await records(db)); const original = byId(before);
    assert.equal(after.size, 4);
    assert.deepEqual(times(after.get("00123-2026").deadlines), [Date.parse(next)]);
    assert.deepEqual(after.get("00123-2026").cpv_codes, ["71000000"]);
    assert.deepEqual(after.get("124-2026").deadlines, []);
    assert.deepEqual(after.get("00125-2026"), original.get("00125-2026"));
    for (const id of ["00123-2026", "124-2026"]) {
      const strip = ({ deadlines, cpv_codes, ...rest }) => rest;
      assert.deepEqual(strip(after.get(id)), strip(original.get(id)));
    }
    assert.equal(after.get("126-2026").review_status, "pending");
    assert.equal(after.get("126-2026").title, "new $kr_body$ and $kr_plan$");
    await db.exec("ROLLBACK;");
    assert.equal(await fingerprint(db), hash);
    // Also execute the exact generated file, including its rollback.
    await db.exec(sql);
    assert.equal(await fingerprint(db), hash);
  } finally { await db.close(); }
});

test("stale full-table fingerprint aborts even if affected rows are unchanged", async () => {
  const { seed, report } = fixture(); const db = await setup(seed);
  try {
    const sql = sqlFromReport(report, seed.length, await fingerprint(db));
    await db.exec("UPDATE public.kr_ted_notices SET title='unrelated change' WHERE publication_number='00125-2026'");
    const changed = await fingerprint(db);
    await assert.rejects(db.exec(sql), /baseline changed/i);
    await db.exec("ROLLBACK;");
    assert.equal(await fingerprint(db), changed);
  } finally { await db.close(); }
});

test("failure after first insert rolls back every preceding operation", async () => {
  const { seed, report, next } = fixture(); const db = await setup(seed);
  try {
    const hash = await fingerprint(db);
    report.writePlan.operations[1].expected.deadlines = [next];
    const sql = sqlFromReport(report, seed.length, hash);
    await assert.rejects(db.exec(sql), /expected staging row no longer matches/i);
    await db.exec("ROLLBACK;");
    assert.equal(await fingerprint(db), hash);
    assert.equal((await records(db)).length, seed.length);
  } finally { await db.close(); }
});

test("normalized existing key blocks insert despite different leading zeroes", async () => {
  const { seed, report } = fixture(); const db = await setup(seed);
  try {
    const hash = await fingerprint(db);
    const row = report.writePlan.operations[0].row;
    row.publication_number = "125-2026";
    row.source_url = "https://ted.europa.eu/da/notice/-/detail/125-2026";
    row.raw_notice["publication-number"] = "125-2026";
    report.candidates[1].id = "125-2026"; report.eformsReview.candidateIds[1] = "125-2026";
    await assert.rejects(db.exec(sqlFromReport(report, seed.length, hash)), /identity mismatch/i);
    await db.exec("ROLLBACK;");
    assert.equal(await fingerprint(db), hash);
  } finally { await db.close(); }
});

test("direct column read grant prevents staging rehearsal", async () => {
  const { seed, report } = fixture(); const db = await setup(seed);
  try {
    const hash = await fingerprint(db);
    await db.exec("GRANT SELECT (title) ON public.kr_ted_notices TO authenticated");
    await assert.rejects(db.exec(sqlFromReport(report, seed.length, hash)), /not private/i);
    await db.exec("ROLLBACK;");
    assert.equal(await fingerprint(db), hash);
  } finally { await db.close(); }
});

test("enabled staging trigger prevents rehearsal", async () => {
  const { seed, report } = fixture(); const db = await setup(seed);
  try {
    const hash = await fingerprint(db);
    await db.exec("CREATE FUNCTION public.noop() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$; CREATE TRIGGER unexpected BEFORE INSERT ON public.kr_ted_notices FOR EACH ROW EXECUTE FUNCTION public.noop()");
    await assert.rejects(db.exec(sqlFromReport(report, seed.length, hash)), /unexpected enabled staging trigger/i);
    await db.exec("ROLLBACK;");
    assert.equal(await fingerprint(db), hash);
  } finally { await db.close(); }
});

const privateRoot = process.env.KUNDERADAR_REHEARSAL_ROOT;
test("full private baseline: exact planned changes and full rollback", { skip: !privateRoot }, async () => {
  const root = resolve(privateRoot);
  const baseline = JSON.parse(readFileSync(resolve(root, "staging.json"), "utf8"));
  const report = JSON.parse(readFileSync(resolve(root, "final-report-supported.json"), "utf8"));
  // Only the six actual baseline fields are reproduced. Other columns use sentinels.
  const seed = baseline.rows.map(row => ({
    ...row, title: "local sentinel", publication_date: "2026-01-01",
    source_url: "https://ted.europa.eu/da/notice/-/detail/" + row.publication_number,
    raw_notice: { sentinel: true },
  }));
  const db = await setup(seed);
  try {
    const prior = byId(await records(db)); const hash = await fingerprint(db);
    const ops = report.writePlan.operations;
    const inserts = ops.filter(x => x.kind === "insert").length;
    const sql = sqlFromReport(report, baseline.count, hash);
    try {
      await db.exec(withoutCommit(sql));
    } catch (error) {
      // The private SQL payload must not appear in test logs.
      throw new Error("Full local rehearsal failed: " + error.message);
    }
    const after = byId(await records(db));
    assert.equal(after.size, baseline.count + inserts);
    assert.ok([...after.values()].every(row => row.review_status === "pending"));
    const modifications = new Map(ops.map(op => [op.publication_number || op.row.publication_number, op]));
    for (const [id, original] of prior) {
      const row = after.get(id); const op = modifications.get(id);
      if (!op) assert.deepEqual(row, original);
      else {
        const strip = ({ deadlines, cpv_codes, ...rest }) => rest;
        assert.deepEqual(strip(row), strip(original));
        assert.deepEqual(times(row.deadlines), times(op.patch.deadlines));
        assert.deepEqual(row.cpv_codes, op.patch.cpv_codes ?? original.cpv_codes);
      }
    }
    for (const op of ops.filter(x => x.kind === "insert")) {
      const row = after.get(op.row.publication_number);
      assert.deepEqual(row.raw_notice, op.row.raw_notice);
      assert.deepEqual(times(row.deadlines), times(op.row.deadlines));
      assert.deepEqual(row.cpv_codes, op.row.cpv_codes);
      assert.equal(row.review_status, "pending");
    }
    await db.exec("ROLLBACK;");
    assert.equal(await fingerprint(db), hash);
    assert.equal((await records(db)).length, baseline.count);
    console.log("Full isolated rehearsal:", baseline.count, "->", after.size,
      "rows;", ops.length, "operations; rollback fingerprint identical");
  } finally { await db.close(); }
});

test("owner-authorized single-statement dry run, commit and exact recovery", { skip: !privateRoot }, async () => {
  const root = resolve(privateRoot);
  const baseline = JSON.parse(readFileSync(resolve(root, "staging.json"), "utf8"));
  const report = JSON.parse(readFileSync(resolve(root, "final-report-supported.json"), "utf8"));
  const seed = baseline.rows.map(row => ({ ...row, title: "local sentinel", publication_date: "2026-01-01",
    source_url: "https://ted.europa.eu/da/notice/-/detail/" + row.publication_number, raw_notice: { sentinel: true } }));
  const db = await setup(seed);
  const generate = (hash, dryRun, afterHash = null) => {
    const script = [
      "import json,sys,hashlib",
      "from prepare_authorized_staging import authorized_sql,undo_sql,envelope",
      "x=json.load(sys.stdin)",
      "p=envelope(x['report'],x['count'],x['fingerprint'])",
      "d=hashlib.sha256(json.dumps(p,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()).hexdigest()",
      "print(undo_sql(p,after_fingerprint=x['afterHash']) if x['afterHash'] else authorized_sql(p,dry_run=x['dryRun'],approval_digest=d),end='')",
    ].join("\n");
    const result = spawnSync("python3", ["-c", script], {
      cwd: pythonDir, input: JSON.stringify({report,count:baseline.count,fingerprint:hash,dryRun,afterHash}),
      encoding: "utf8", maxBuffer: 16*1024*1024,
    });
    assert.equal(result.status,0,result.stderr);
    return result.stdout;
  };
  try {
    const original = await fingerprint(db);
    const dry = generate(original,true);
    await assert.rejects(db.exec(dry), err => err.message.includes("KUNDERADAR_DRY_RUN_OK_542_ROLLED_BACK"));
    assert.equal(await fingerprint(db),original);
    await db.exec(generate(original,false)).catch(e => { throw Error("Commit test: " + e.message); });
    const after = await fingerprint(db);
    assert.notEqual(after,original);
    assert.equal((await records(db)).length,1253);
    await assert.rejects(db.exec(generate(original,false)), e => e.message.includes("baseline changed"));
    await db.exec(generate(original,false,after)).catch(e => { throw Error("Recovery test: " + e.message); });
    assert.equal(await fingerprint(db),original);
    assert.equal((await records(db)).length,979);
    console.log("Authorized mode: deliberate dry-run rollback; commit; repeat blocked; exact undo verified");
  } finally { await db.close(); }
});
