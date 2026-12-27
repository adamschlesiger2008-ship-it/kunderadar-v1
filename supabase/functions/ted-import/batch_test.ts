import { deepStrictEqual, equal, throws } from "node:assert/strict";
import {
  type Baseline,
  buildBatch,
  type Snapshot,
  snapshotRows,
} from "./batch.ts";
import { legacyTenderDeadline, parseTedXml } from "./ted-xml.ts";

const AS_OF = "2026-12-07T18:31:00.000Z";
const prefix = new URL("../../../tools/ted_xml/fixtures/", import.meta.url);

async function fixture(id: string) {
  const file = await Deno.open(
    new URL(id.padStart(8, "0") + "-2026.xml.gz", prefix),
  );
  return await new Response(
    file.readable.pipeThrough(new DecompressionStream("gzip")),
  ).text();
}

function searchRow(id: string, publicationDate = "2026-12-03") {
  return {
    "publication-number": id + "-2026",
    "publication-date": publicationDate,
  };
}

function snapshot(
  active: ReturnType<typeof searchRow>[],
  older = active.slice(0, 0),
): Snapshot {
  return {
    asOf: AS_OF,
    sets: {
      active: { rows: active, reported: active.length },
      all: { rows: active, reported: active.length },
      buyer: { rows: [], reported: 0 },
      older: { rows: older, reported: older.length },
      olderBuyer: { rows: [], reported: 0 },
    },
  };
}

function existing(
  publication_number: string,
  review_status: Baseline["rows"][number]["review_status"] = "verified",
) {
  return {
    publication_number,
    review_status,
    first_seen_at: "2026-12-06T10:00:05Z",
    last_seen_at: "2026-12-06T10:00:00Z",
    deadlines: ["2027-01-01T10:00:00Z"],
    cpv_codes: ["72000000"],
  };
}

Deno.test("batch includes older Danish delivery, deduplicates search sets and preserves staging metadata", async () => {
  const olderFile = await Deno.open(
    new URL("batch/476509-2026.xml.gz", prefix),
  );
  const notice = parseTedXml(
    await new Response(
      olderFile.readable.pipeThrough(new DecompressionStream("gzip")),
    ).text(),
  );
  const older = searchRow("476509", "2026-07-10");
  const baseline = { count: 1, rows: [existing("00476509-2026")] };
  const report = buildBatch(
    snapshot([], [older]),
    new Map([[notice.publication, notice]]),
    {},
    baseline,
  );
  equal(report.writePlan.releaseReady, true);
  deepStrictEqual(report.candidates.map((row) => row.cohorts), [["older"]]);
  equal(report.writePlan.operations.length, 1);
  const op = report.writePlan.operations[0];
  if (op.kind !== "update") throw new Error("expected update");
  equal(op.publication_number, "00476509-2026");
  equal(op.expected?.last_seen_at, "2026-12-06T10:00:00Z");
  deepStrictEqual(Object.keys(op.patch!), ["deadlines", "cpv_codes"]);
  equal(report.writePlan.visibility.length, 1);
  equal(snapshotRows(snapshot([older])).sources.size, 1);
});

Deno.test("only the exact replaced version is suppressed and previous review is retained", async () => {
  const current = parseTedXml(await fixture("841504"));
  const original = parseTedXml(await fixture("839785"));
  const revised = { ...original, ...current.replaces! };
  const rows = [searchRow("839785"), searchRow("841504")];
  const baseline = {
    count: 2,
    rows: [existing("839785-2026"), existing("841504-2026", "excluded")],
  };
  const report = buildBatch(
    snapshot(rows),
    new Map([[original.publication, revised], [current.publication, current]]),
    {},
    baseline,
  );
  deepStrictEqual(report.suppressed, ["839785-2026"]);
  deepStrictEqual(report.writePlan.operations, [{
    kind: "suppress",
    publication_number: "839785-2026",
    expected: baseline.rows[0],
    patch: { deadlines: [] },
  }]);
  deepStrictEqual(report.writePlan.visibility, []);
});

Deno.test("missing, conflicting or duplicated notice evidence cannot enter visibility", async () => {
  const notice = parseTedXml(await fixture("839785"));
  const nonDanish = {
    ...notice,
    lots: notice.lots.map((lot) => ({
      ...lot,
      places: [{ countries: ["FRA"], nuts: ["DK01"] }],
    })),
  };
  const report = buildBatch(
    snapshot([searchRow("839785"), searchRow("841504")]),
    new Map([[notice.publication, nonDanish]]),
    { "841504-2026": "malformed XML" },
    { count: 0, rows: [] },
  );
  equal(report.writePlan.releaseReady, false);
  equal(report.candidates.length, 0);
  equal(report.geographyReview.length, 1);
  equal(report.coverage.missing[0].reason, "malformed XML");
  throws(() =>
    snapshotRows(snapshot([searchRow("839785"), searchRow("00839785")]))
  );
  const duplicates = buildBatch(
    snapshot([searchRow("839785"), searchRow("841504")]),
    new Map([[notice.publication, notice], ["841504-2026", {
      ...notice,
      publication: "841504-2026",
    }]]),
    {},
  );
  equal(duplicates.duplicates.length, 1);
  equal(duplicates.candidates.length, 0);
});

Deno.test("buyer fallback stays separate and an active lot cannot borrow Danish geography from another lot", async () => {
  const notice = parseTedXml(await fixture("839785"));
  const [lot] = notice.lots;
  const mixed = {
    ...notice,
    buyers: [{ countries: ["DNK"], nuts: ["DK01"] }],
    lots: [
      {
        ...lot,
        places: [],
        deadline: undefined,
        participationDeadline: "2027-01-11T08:00:00Z",
      },
      { ...lot, deadline: "2026-12-01T00:00:00Z" },
    ],
  };
  const report = buildBatch(
    snapshot([searchRow("839785")]),
    new Map([[notice.publication, mixed]]),
    {},
  );
  equal(report.candidates.length, 0);
  equal(
    report.buyerFallback[0].lots[0].deadlines.participation,
    "2027-01-11T08:00:00Z",
  );
});

Deno.test("legacy deadline is review evidence and legacy identity must match", () => {
  const xml =
    '<TED_EXPORT xmlns="http://publications.europa.eu/resource/schema/ted/R2.0.9/publication">' +
    "<CODED_DATA_SECTION><NOTICE_DATA><NO_DOC_OJS>2020/S 024-053819</NO_DOC_OJS></NOTICE_DATA></CODED_DATA_SECTION>" +
    "<FORM_SECTION><F02_2014><PROCEDURE><DATE_RECEIPT_TENDERS>2026-12-31</DATE_RECEIPT_TENDERS>" +
    "<TIME_RECEIPT_TENDERS>23:00</TIME_RECEIPT_TENDERS></PROCEDURE></F02_2014></FORM_SECTION></TED_EXPORT>";
  equal(legacyTenderDeadline(xml, "53819-2020"), "2026-12-31T22:00:00.000Z");
  throws(() => legacyTenderDeadline(xml, "53820-2020"));
});

Deno.test("ALL-only evidence can suppress an old identity but cannot make itself visible", async () => {
  const prior = parseTedXml(await fixture("839785"));
  const correction = parseTedXml(await fixture("841504"));
  const source = snapshot([searchRow("839785")]);
  source.sets.all = {
    rows: [searchRow("839785"), searchRow("841504")],
    reported: 2,
  };
  const notices = new Map([
    [prior.publication, { ...prior, ...correction.replaces! }],
    [correction.publication, correction],
  ]);
  const report = buildBatch(source, notices, {});
  deepStrictEqual(report.suppressed, ["839785-2026"]);
  deepStrictEqual(report.candidates, []);
});

Deno.test("confirmed legacy is separate from eForms manual review, never a production release", async () => {
  const notice = parseTedXml(await fixture("839785"));
  const legacy = searchRow("53819", "2020-01-30");
  legacy["publication-number"] = "53819-2020";
  const baseline = { count: 1, rows: [existing("839785-2026")] };
  const report = buildBatch(
    snapshot([searchRow("839785")], [legacy]),
    new Map([[notice.publication, notice]]),
    { "53819-2020": "legacy tender needs manual amendment review" },
    baseline,
    new Set(["53819-2020"]),
  );
  equal(report.coverage.legacyManualReview.length, 1);
  equal(report.coverage.unresolvedXml.length, 0);
  equal(report.eformsReview.readyForManualReview, true);
  deepStrictEqual(report.eformsReview.candidateIds, ["839785-2026"]);
  equal(report.eformsReview.productionReady, false);
  equal(report.writePlan.releaseReady, false);
  deepStrictEqual(report.writePlan.visibility, []);
});

Deno.test("missing or unverified old XML still blocks the eForms review list", async () => {
  const notice = parseTedXml(await fixture("839785"));
  const legacy = searchRow("53819", "2020-01-30");
  legacy["publication-number"] = "53819-2020";
  const report = buildBatch(
    snapshot([searchRow("839785")], [legacy]),
    new Map([[notice.publication, notice]]),
    { "53819-2020": "legacy tender needs manual amendment review" },
    { count: 1, rows: [existing("839785-2026")] },
  );
  equal(report.coverage.legacyManualReview.length, 0);
  equal(report.coverage.unresolvedXml.length, 1);
  equal(report.eformsReview.readyForManualReview, false);
  deepStrictEqual(report.eformsReview.candidateIds, []);
  deepStrictEqual(report.writePlan.visibility, []);
});

Deno.test("unsupported legacy namespace cannot be considered confirmed", () => {
  throws(
    () => legacyTenderDeadline("<TED_EXPORT/>", "53819-2020"),
    /Unsupported legacy XML format/,
  );
});

Deno.test("historic TED S01 and S02 namespaces retain identity and manual deadline evidence", () => {
  for (
    const ns of [
      "http://formex.publications.europa.eu/ted/schema/export/R2.0.9.S01.E01",
      "ted/R2.0.9.S02/publication",
    ]
  ) {
    const xml = '<TED_EXPORT xmlns="' + ns + '">' +
      "<CODED_DATA_SECTION><NOTICE_DATA><NO_DOC_OJS>2017/S 094-184013</NO_DOC_OJS></NOTICE_DATA></CODED_DATA_SECTION>" +
      "<FORM_SECTION><F02_2014><PROCEDURE><DATE_RECEIPT_TENDERS>2027-01-01</DATE_RECEIPT_TENDERS>" +
      "<TIME_RECEIPT_TENDERS>12:00</TIME_RECEIPT_TENDERS></PROCEDURE></F02_2014></FORM_SECTION></TED_EXPORT>";
    equal(
      legacyTenderDeadline(xml, "184013-2017"),
      "2027-01-01T11:00:00.000Z",
    );
    throws(
      () => legacyTenderDeadline(xml, "184014-2017"),
      /Legacy XML publication number mismatch/,
    );
  }
});

Deno.test("historic namespace lookalike is not trusted", () => {
  throws(
    () =>
      legacyTenderDeadline(
        '<TED_EXPORT xmlns="ted/R2.0.9.S02/publication/fake"/>',
        "184013-2017",
      ),
    /Unsupported legacy XML format/,
  );
});
