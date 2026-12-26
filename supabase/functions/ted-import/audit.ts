/** Compare a frozen public TED snapshot. Run with read access to that snapshot only. */
import { type SearchNotice, toRow, xmlComparison } from "./handler.ts";
import {
  geographicBasis,
  noticeIdentity,
  parseTedXml,
  publicationKey,
  submissionDeadlines,
  supersededNotices,
  type TedXmlNotice,
} from "./ted-xml.ts";

type SearchSet = {
  rows?: SearchNotice[];
  error?: string;
  scope: string;
  query: string;
  reported?: number;
};
type Snapshot = { asOf: string; sets: Record<string, SearchSet> };

const [snapshotPath, xmlDirectory] = Deno.args;
if (!snapshotPath || !xmlDirectory) {
  throw new Error(
    "Usage: deno run --allow-read=<snapshot>,<xml-directory> audit.ts <snapshot> <xml-directory>",
  );
}

const snapshot: Snapshot = JSON.parse(await Deno.readTextFile(snapshotPath));
const now = Date.parse(snapshot.asOf);
if (!Number.isFinite(now) || !snapshot.sets.active?.rows) {
  throw new Error("Invalid snapshot");
}
const ids = new Set(
  Object.values(snapshot.sets).flatMap((set) =>
    (set.rows ?? []).map((row) =>
      publicationKey(String(row["publication-number"]))
    )
  ),
);
const xml = new Map<string, TedXmlNotice>();
const missing: string[] = [];
const invalid: Record<string, string> = {};
let bytes = 0;
const started = performance.now();

for (const id of ids) {
  try {
    const data = await Deno.readFile(xmlDirectory + "/" + id + ".xml");
    bytes += data.length;
    const notice = parseTedXml(
      new TextDecoder("utf-8", { fatal: true }).decode(data),
    );
    if (notice.publication !== id) {
      throw new Error("XML publication number does not match file");
    }
    xml.set(id, notice);
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) missing.push(id);
    else invalid[id] = error instanceof Error ? error.message : String(error);
  }
}

const superseded = supersededNotices(xml.values());
const core = new Set(
  snapshot.sets.active.rows.map((row) =>
    publicationKey(String(row["publication-number"]))
  ),
);
const all = new Set(
  (snapshot.sets.all?.rows ?? []).map((row) =>
    publicationKey(String(row["publication-number"]))
  ),
);
const isFuture = (deadline: string) => Date.parse(deadline) > now;

function getMetrics(searchRows: SearchNotice[]) {
  const baseline = searchRows.map((row) => toRow(row, snapshot.asOf));
  const receipt = searchRows.map((row) => toRow(row, snapshot.asOf, true));
  const covered = baseline.filter((row) =>
    xml.has(publicationKey(row.publication_number))
  );
  const paired = xmlComparison(covered, xml, now);
  const allLegacy = baseline.filter((row) => row.deadlines.some(isFuture));
  const allReceipt = receipt.filter((row) => row.deadlines.some(isFuture));
  const receiptCovered = receipt.filter((row) =>
    xml.has(publicationKey(row.publication_number))
  );
  const receiptComparison = xmlComparison(receiptCovered, xml, now);
  const legacyIds = new Set(allLegacy.map((row) => row.publication_number));
  const receiptIds = new Set(allReceipt.map((row) => row.publication_number));

  const open = paired.futureIds.map((id) => xml.get(publicationKey(id))!);
  const performance: string[] = [];
  const buyer: string[] = [];
  const unknown: string[] = [];
  let participationOnly = 0;
  let geographicCrossLot = 0;
  const dynamicPurchasing: string[] = [];
  for (const notice of open) {
    const openLots = notice.lots.filter((lot) =>
      submissionDeadlines(lot).some(isFuture)
    );
    if (!openLots.some((lot) => lot.deadline && isFuture(lot.deadline))) {
      participationOnly++;
    }
    if (openLots.some((lot) => lot.dps)) {
      dynamicPurchasing.push(notice.publication);
    }
    const bases = openLots.map((lot) => geographicBasis(lot, notice.buyers));
    if (bases.includes("performance")) performance.push(notice.publication);
    else if (bases.includes("buyer")) buyer.push(notice.publication);
    else {
      unknown.push(notice.publication);
      if (
        notice.lots.some((lot) =>
          geographicBasis(lot, notice.buyers) === "performance"
        )
      ) geographicCrossLot++;
    }
  }

  return {
    resultCount: baseline.length,
    xmlCovered: covered.length,
    legacy: allLegacy.length,
    receipt: allReceipt.length,
    receiptAdded: [...receiptIds].filter((id) => !legacyIds.has(id)),
    receiptRemoved: [...legacyIds].filter((id) => !receiptIds.has(id)),
    pairedLegacy: paired.before,
    pairedReceipt: receiptComparison.before,
    pairedXml: paired.after,
    xmlAdded: paired.added,
    xmlRemoved: paired.removed,
    receiptVsXml: {
      added: receiptComparison.added,
      removed: receiptComparison.removed,
      deadlineChanges: receiptComparison.changes.filter((change) => {
        const original = receipt.find((row) =>
          row.publication_number === change.publicationNumber
        )!;
        const oldTimes = new Set(
          original.deadlines.map((deadline) => Date.parse(deadline)),
        );
        const newTimes = new Set(
          change.deadlines.map((deadline) => Date.parse(deadline)),
        );
        return oldTimes.size !== newTimes.size ||
          [...newTimes].some((time) => !oldTimes.has(time));
      }).length,
    },
    cpvChanged: paired.changes.filter((change) => {
      const row = baseline.find((item) =>
        item.publication_number === change.publicationNumber
      )!;
      return row.cpv_codes.length !== change.cpvCodes.length ||
        change.cpvCodes.some((code) => !row.cpv_codes.includes(code));
    }).map((change) => change.publicationNumber),
    superseded: covered.filter((row) =>
      superseded.has(
        noticeIdentity(xml.get(publicationKey(row.publication_number))!),
      )
    )
      .map((row) => row.publication_number),
    performance,
    buyer,
    unknown,
    geographicCrossLot,
    participationOnly,
    dynamicPurchasing,
  };
}

const cohorts: Record<string, unknown> = {};
for (const [label, set] of Object.entries(snapshot.sets)) {
  if (!set.rows) {
    cohorts[label] = { error: set.error, query: set.query };
    continue;
  }
  cohorts[label] = getMetrics(set.rows);
}
if (snapshot.sets.all?.rows) {
  cohorts.allOnly = getMetrics(snapshot.sets.all.rows.filter(
    (row) => !core.has(publicationKey(String(row["publication-number"]))),
  ));
}
if (snapshot.sets.older?.rows) {
  cohorts.olderOnly = getMetrics(snapshot.sets.older.rows.filter(
    (row) => !all.has(publicationKey(String(row["publication-number"]))),
  ));
}

const identityGroups = new Map<string, string[]>();
for (const notice of xml.values()) {
  const identity = noticeIdentity(notice);
  const publications = identityGroups.get(identity) ?? [];
  publications.push(notice.publication);
  identityGroups.set(identity, publications);
}
console.log(JSON.stringify(
  {
    asOf: snapshot.asOf,
    expected: ids.size,
    parsed: xml.size,
    missing,
    invalid,
    bytes,
    parseAndCompareMs: Math.round(performance.now() - started),
    rssMiB: Math.round(Deno.memoryUsage().rss / 1024 ** 2),
    corrections: [...xml.values()].filter((notice) => notice.replaces).length,
    duplicateIdentities: [...identityGroups.values()].filter((group) =>
      group.length > 1
    ),
    cohorts,
  },
  null,
  2,
));
