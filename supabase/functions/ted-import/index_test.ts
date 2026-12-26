import { deepStrictEqual, equal, throws } from "node:assert/strict";
import { createTedImport } from "./handler.ts";
import {
  deadlineUtc,
  geographicBasis,
  parseTedXml,
  submissionDeadlines,
} from "./ted-xml.ts";

const NOW = Date.parse("2026-12-03T19:00:00Z");
const KEY = "sb_secret_test_fixture";
const FIXTURES = new URL("../../../tools/ted_xml/fixtures/", import.meta.url);

async function fixture(id: string) {
  const file = await Deno.open(new URL(id + "-2026.xml.gz", FIXTURES));
  return await new Response(
    file.readable.pipeThrough(new DecompressionStream("gzip")),
  ).text();
}

function notice(id: string, deadlines: string[] = []) {
  return {
    "publication-number": id + "-2026",
    "publication-date": "2026-12-03T00:00:00Z",
    "classification-cpv": ["72000000", "72000000", "invalid"],
    deadline: deadlines,
  };
}

function request(body: unknown = {}, dryRun = false, key = KEY) {
  return new Request(
    "http://fixture.invalid/ted-import" + (dryRun ? "?dry_run=1" : ""),
    {
      method: "POST",
      headers: { apikey: key },
      body: JSON.stringify(body),
    },
  );
}

function setup(
  pages: { notices: ReturnType<typeof notice>[]; totalNoticeCount: number }[],
  now = NOW,
  useReceipt = false,
  allowWrites = true,
) {
  const writes: unknown[] = [];
  const calls: unknown[] = [];
  const handler = createTedImport({
    env(name) {
      return {
        SUPABASE_SECRET_KEYS: JSON.stringify({ ted_import: KEY }),
        SUPABASE_URL: "https://database.invalid",
        TED_USE_RECEIPT_DEADLINES: String(useReceipt),
        TED_ENABLE_STAGING_WRITES: String(allowWrites),
      }[name];
    },
    now: () => now,
    fetch(input, init) {
      const body = JSON.parse(String(init?.body));
      if (input === "https://api.ted.europa.eu/v3/notices/search") {
        calls.push(body);
        return Promise.resolve(Response.json(pages[body.page - 1]));
      }
      equal(
        input,
        "https://database.invalid/rest/v1/kr_ted_notices?on_conflict=publication_number",
      );
      equal(new Headers(init?.headers).get("apikey"), KEY);
      writes.push(body);
      return Promise.resolve(new Response(null, { status: 204 }));
    },
  });
  return { handler, writes, calls };
}

Deno.test("TED XML restores lot deadlines and keeps publication count distinct from lots", async () => {
  const dates = ["2027-01-11T08:00:00Z"];
  const notices = [
    notice("839785"),
    notice("842268"),
    notice("842034", dates),
    notice("839910", dates),
    notice("12345", dates),
  ];
  const { handler, calls, writes } = setup([
    { notices: notices.slice(0, 3), totalNoticeCount: 5 },
    { notices: notices.slice(3), totalNoticeCount: 5 },
  ]);
  const xml = await Promise.all(
    ["00839785", "00842268", "00842034", "00839910"].map(fixture),
  );
  const result = await handler(request(xml, true));
  equal(result.status, 200);
  const resultBody = await result.json();
  deepStrictEqual({
    ...resultBody,
    changes: resultBody.changes.map((change: { publicationNumber: string }) =>
      change.publicationNumber
    ),
  }, {
    ok: true,
    mode: "XML snapshot dry run",
    evaluated: 5,
    xmlCovered: 4,
    before: 3,
    after: 3,
    added: ["839785-2026", "842268-2026"],
    removed: ["842034-2026", "839910-2026"],
    futureIds: ["839785-2026", "842268-2026", "12345-2026"],
    changes: ["839785-2026", "842268-2026", "842034-2026", "839910-2026"],
  });
  deepStrictEqual(resultBody.changes[0].deadlines, [
    "2027-01-11T08:00:00.000Z",
  ]);
  equal(parseTedXml(xml[1]).lots.length, 54);
  equal(calls.length, 2);
  equal((calls[0] as { scope: string }).scope, "ACTIVE");
  deepStrictEqual(writes, []);
});

Deno.test("correction suppresses only the replaced UUID and version", async () => {
  const correction = await fixture("00841504");
  const original = parseTedXml(await fixture("00839785"));
  const changed = parseTedXml(correction).replaces!;
  const prior = (await fixture("00839785"))
    .replace(original.id, changed.id)
    .replace("<cbc:VersionID>01", "<cbc:VersionID>" + changed.version);
  const date = ["2027-01-11T08:00:00Z"];
  const { handler, writes } = setup([{
    notices: [notice("839785", date), notice("841504", date)],
    totalNoticeCount: 2,
  }]);
  const res = await handler(request([prior, correction], true));
  equal(res.status, 200);
  deepStrictEqual((await res.json()).removed, ["839785-2026"]);
  const differentVersion = prior.replace(
    "<cbc:VersionID>" + changed.version + "</cbc:VersionID>",
    "<cbc:VersionID>99</cbc:VersionID>",
  );
  const current = await handler(request([differentVersion, correction], true));
  deepStrictEqual((await current.json()).removed, []);
  deepStrictEqual(writes, []);
});

Deno.test("date normalization handles explicit offsets, midnight and Copenhagen DST", () => {
  equal(
    deadlineUtc("2027-01-11+01:00", "08:00:00Z"),
    "2027-01-11T08:00:00.000Z",
  );
  equal(deadlineUtc("2027-07-01", "12:00:00"), "2027-07-01T10:00:00.000Z");
  equal(deadlineUtc("2027-07-01"), "2027-07-01T21:59:59.000Z");
  equal(deadlineUtc("2027-10-31", "02:30:00"), "2027-10-31T00:30:00.000Z");
  equal(deadlineUtc("2027-03-28", "02:30:00"), undefined);
  equal(deadlineUtc("2027-02-29", "12:00:00"), undefined);
});

Deno.test("XML namespaces, lot CPV and NUTS are preserved", async () => {
  const xml = await fixture("00841648");
  const data = parseTedXml(
    xml.replaceAll("cac:", "aggregate:").replace(
      "xmlns:cac",
      "xmlns:aggregate",
    ),
  );
  equal(data.lots.length, 3);
  equal(
    data.lots.some((lot) => lot.mainCpv.some((cpv) => cpv.startsWith("9051"))),
    true,
  );
  equal(
    data.lots.some((lot) => lot.nuts.some((nuts) => nuts.startsWith("DK01"))),
    true,
  );
  throws(() => parseTedXml("<!DOCTYPE foo><foo />"));
  throws(() => parseTedXml("<html/>"));
});

Deno.test("dry run fails closed on invalid XML and untrusted requests", async () => {
  const { handler, writes, calls } = setup([]);
  equal((await handler(request(["<html>"], true))).status, 400);
  const xml = await fixture("00839785");
  equal((await handler(request([xml, xml], true))).status, 400);
  equal((await handler(request([xml], true, "wrong"))).status, 403);
  equal(
    (await handler(new Request("http://fixture.invalid/ted-import"))).status,
    405,
  );
  deepStrictEqual(writes, []);
  deepStrictEqual(calls, []);
});

Deno.test("normal handler keeps single atomic staging upsert and response contract", async () => {
  const { handler, writes } = setup([{
    notices: [notice("839785", ["2027-01-11T08:00:00Z", "2027-01-11"])],
    totalNoticeCount: 1,
  }]);
  const result = await handler(request());
  deepStrictEqual(await result.json(), {
    ok: true,
    imported: 1,
    withFutureDeadline: 1,
    mode: "internal staging",
  });
  equal(writes.length, 1);
  const [row] = writes[0] as Record<string, unknown>[];
  equal(row.publication_number, "839785-2026");
  equal(row.review_status, "pending");
  deepStrictEqual(row.cpv_codes, ["72000000"]);
  deepStrictEqual(row.deadlines, ["2027-01-11T08:00:00Z"]);
});

Deno.test("incomplete search cannot write a partial import", async () => {
  const { handler, writes } = setup([
    { notices: [notice("839785")], totalNoticeCount: 2 },
    { notices: [], totalNoticeCount: 2 },
  ]);
  equal((await handler(request())).status, 502);
  deepStrictEqual(writes, []);
});

Deno.test("read-only 7 December sample reproduces the four missing API deadlines", async () => {
  const snapshot = [
    ["839785", "2026-12-15T15:00:00.000Z", ["72000000"]],
    ["840633", "2027-01-29T13:00:00.000Z", ["60140000", "60130000"]],
    ["841504", null, ["38000000", "33100000"]],
    ["841648", null, ["90512000", "90511000"]],
    ["842268", null, [
      "33141000",
      "33000000",
      "33100000",
      "33140000",
      "33141600",
      "33141610",
    ]],
    ["842586", null, ["33140000", "33168000"]],
  ] as const;
  const { handler, writes } = setup([{
    notices: snapshot.map(([id, date, cpv]) => ({
      ...notice(id, date ? [date] : []),
      "classification-cpv": [...cpv],
    })),
    totalNoticeCount: snapshot.length,
  }], Date.parse("2026-12-07T05:06:26.908Z"));
  const xml = await Promise.all(
    snapshot.map(([id]) => fixture(id.padStart(8, "0"))),
  );
  const result = await handler(request(xml, true));
  equal(result.status, 200);
  const comparison = await result.json();
  equal(comparison.before, 2);
  equal(comparison.after, 6);
  equal(comparison.xmlCovered, 6);
  deepStrictEqual(comparison.added, [
    "841504-2026",
    "841648-2026",
    "842268-2026",
    "842586-2026",
  ]);
  deepStrictEqual(comparison.removed, []);
  deepStrictEqual(writes, []);
});

Deno.test("receipt dry run and flagged staging use only receipt deadline fields", async () => {
  const expiry = "2027-01-11T08:00:00Z";
  const { handler, writes } = setup(
    [{
      notices: [
        { ...notice("839785"), "deadline-receipt-request": [expiry, expiry] },
        notice("839910", [expiry]),
        { ...notice("841504"), "deadline-receipt-request": [expiry] },
      ] as ReturnType<typeof notice>[],
      totalNoticeCount: 3,
    }],
    NOW,
    true,
  );
  const dryRun = await handler(
    new Request("http://fixture.invalid/?dry_run=receipt", {
      method: "POST",
      headers: { apikey: KEY },
    }),
  );
  deepStrictEqual(await dryRun.json(), {
    ok: true,
    mode: "receipt deadline dry run",
    evaluated: 3,
    before: 1,
    after: 2,
  });
  equal(writes.length, 0);
  const result = await handler(request());
  equal(result.status, 200);
  const [rows] = writes as { deadlines: string[] }[][];
  deepStrictEqual(rows.map((row) => row.deadlines), [[expiry], [], [expiry]]);
});

Deno.test("padded duplicates and a timed-out search fail before staging", async () => {
  const duplicate = setup([{
    notices: [notice("839785"), notice("00839785")],
    totalNoticeCount: 2,
  }]);
  equal((await duplicate.handler(request())).status, 502);
  deepStrictEqual(duplicate.writes, []);
  const timedOut = setup([{
    notices: [notice("839785")],
    totalNoticeCount: 1,
    timedOut: true,
  } as { notices: ReturnType<typeof notice>[]; totalNoticeCount: number }]);
  equal((await timedOut.handler(request())).status, 502);
  deepStrictEqual(timedOut.writes, []);
});

Deno.test("submission keeps participation distinct from a tender and a question deadline", async () => {
  const xml = (await fixture("00839785"))
    .replaceAll(
      "TenderSubmissionDeadlinePeriod",
      "ParticipationRequestReceptionPeriod",
    );
  const lot = parseTedXml(xml).lots[0];
  equal(lot.deadline, undefined);
  equal(lot.participationDeadline, "2027-01-11T08:00:00.000Z");
  deepStrictEqual(submissionDeadlines(lot), [lot.participationDeadline]);
});

Deno.test("geography requires a Danish delivery location before using buyer fallback", async () => {
  const { lots: [lot] } = parseTedXml(await fixture("00839785"));
  const danish = { nuts: ["DK011"], countries: ["DNK"] };
  const foreign = { nuts: ["SE110"], countries: ["SWE"] };
  equal(
    geographicBasis({ ...lot, places: [danish] }, [foreign], "DK01"),
    "performance",
  );
  equal(geographicBasis({ ...lot, places: [foreign] }, [danish]), "none");
  equal(geographicBasis({ ...lot, places: [] }, [danish], "DK01"), "buyer");
  equal(geographicBasis({ ...lot, places: [] }, [danish, undefined]), "none");
  equal(
    geographicBasis({ ...lot, places: [{ nuts: [], countries: ["DNK"] }] }, []),
    "performance",
  );
});

Deno.test("receipt flag cannot overwrite staging when TED omits all receipt deadlines", async () => {
  const { handler, writes } = setup(
    [{
      notices: [notice("839785", ["2027-01-11T08:00:00Z"])],
      totalNoticeCount: 1,
    }],
    NOW,
    true,
  );
  equal((await handler(request())).status, 502);
  deepStrictEqual(writes, []);
});

Deno.test("read-only deployment cannot write staging without explicit permission", async () => {
  const { handler, writes } = setup(
    [{
      notices: [notice("839785", ["2027-01-11T08:00:00Z"])],
      totalNoticeCount: 1,
    }],
    NOW,
    false,
    false,
  );
  const ordinary = await handler(request());
  equal(ordinary.status, 409);
  deepStrictEqual(writes, []);
  const receiptDryRun = await handler(
    new Request(
      "http://fixture.invalid/?dry_run=receipt",
      { method: "POST", headers: { apikey: KEY } },
    ),
  );
  equal(receiptDryRun.status, 200);
  deepStrictEqual(writes, []);
});
