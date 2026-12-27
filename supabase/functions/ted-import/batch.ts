import { type SearchNotice, toRow, xmlComparison } from "./handler.ts";
import {
  deadlineUtc,
  geographicBasis,
  legacyTenderDeadline,
  noticeIdentity,
  parseTedXml,
  publicationKey,
  supersededNotices,
  type TedXmlNotice,
} from "./ted-xml.ts";

export type SearchSet = {
  rows?: SearchNotice[];
  reported?: number;
  error?: string;
};
export type Snapshot = { asOf: string; sets: Record<string, SearchSet> };
type ExistingRow = {
  publication_number: string;
  first_seen_at: string;
  last_seen_at: string;
  review_status: "pending" | "verified" | "excluded";
  deadlines: string[];
  cpv_codes: string[];
};
export type Baseline = { rows: ExistingRow[]; count: number };
export const cohorts = [
  "active",
  "all",
  "buyer",
  "older",
  "olderBuyer",
] as const;

export function snapshotRows(snapshot: Snapshot) {
  const sources = new Map<string, { row: SearchNotice; cohorts: string[] }>();
  const errors: string[] = [];
  if (!Number.isFinite(Date.parse(snapshot.asOf))) {
    throw new Error("Invalid snapshot clock");
  }
  for (const cohort of cohorts) {
    const set = snapshot.sets[cohort];
    if (!set?.rows || set.rows.length !== set.reported) {
      errors.push(cohort);
      continue;
    }
    const seen = new Set<string>();
    for (const row of set.rows) {
      const key = publicationKey(String(row["publication-number"]));
      if (seen.has(key)) {
        throw new Error("Duplicate publication in " + cohort + ": " + key);
      }
      seen.add(key);
      const source = sources.get(key);
      if (source) {
        if (row["publication-date"] !== source.row["publication-date"]) {
          throw new Error(
            "Search cohorts disagree on publication date: " + key,
          );
        }
        source.cohorts.push(cohort);
      } else sources.set(key, { row, cohorts: [cohort] });
    }
  }
  if (
    !errors.includes("active") && !errors.includes("all") &&
    [...sources.values()].some(({ cohorts }) =>
      cohorts.includes("active") && !cohorts.includes("all")
    )
  ) {
    errors.push("active/all mismatch");
  }
  if (!sources.size) throw new Error("Empty TED snapshot");
  return { sources, errors };
}

function inconsistentPlace(lot: TedXmlNotice["lots"][number]) {
  return lot.places.some(({ countries, nuts }) =>
    countries.length && nuts.length &&
    countries.includes("DNK") !== nuts.some((code) => code.startsWith("DK"))
  );
}

function classify(notice: TedXmlNotice, now: number) {
  const future = (deadline?: string) =>
    deadline && Date.parse(deadline) > now ? deadline : undefined;
  return notice.lots.flatMap((lot) => {
    const deadlines = {
      tender: future(lot.deadline),
      participation: future(lot.participationDeadline),
      expression: future(lot.expressionDeadline),
    };
    if (!Object.values(deadlines).some(Boolean)) return [];
    const conflict = inconsistentPlace(lot);
    const basis = conflict ? "none" : geographicBasis(lot, notice.buyers);
    return [{
      id: lot.id ?? null,
      deadlines,
      basis,
      conflict,
      nuts: lot.nuts,
      places: lot.places,
      buyerNuts: basis === "buyer"
        ? [...new Set(notice.buyers.flatMap((b) => b?.nuts ?? []))]
        : [],
      mainCpv: lot.mainCpv,
      additionalCpv: lot.additionalCpv,
      dps: lot.dps,
    }];
  });
}

function validateBaseline(baseline?: Baseline) {
  if (!baseline) return new Map<string, ExistingRow>();
  if (baseline.rows.length !== baseline.count) {
    throw new Error("Incomplete staging baseline");
  }
  const existing = new Map<string, ExistingRow>();
  for (const row of baseline.rows) {
    const id = publicationKey(row.publication_number);
    if (existing.has(id)) {
      throw new Error("Duplicate normalized staging key: " + id);
    }
    if (
      !["pending", "verified", "excluded"].includes(row.review_status) ||
      !Number.isFinite(Date.parse(row.first_seen_at)) ||
      !Number.isFinite(Date.parse(row.last_seen_at)) ||
      !Array.isArray(row.deadlines) || row.deadlines.some((value) =>
        !Number.isFinite(Date.parse(value))
      ) ||
      !Array.isArray(row.cpv_codes) ||
      row.cpv_codes.some((cpv) => !/^\d{8}$/.test(cpv))
    ) {
      throw new Error("Invalid staging baseline row: " + id);
    }
    existing.set(id, row);
  }
  return existing;
}

export function buildBatch(
  snapshot: Snapshot,
  notices: Map<string, TedXmlNotice>,
  unavailable: Record<string, string>,
  baseline?: Baseline,
  confirmedLegacy: ReadonlySet<string> = new Set(),
) {
  const { sources, errors } = snapshotRows(snapshot);
  const existing = validateBaseline(baseline);
  const now = Date.parse(snapshot.asOf);
  const superseded = supersededNotices(notices.values());
  const identities = new Map<string, string[]>();
  for (const [id, notice] of notices) {
    const identity = noticeIdentity(notice);
    const group = identities.get(identity) ?? [];
    group.push(id);
    identities.set(identity, group);
  }
  const duplicates = [...identities.values()].filter((group) =>
    group.length > 1
  );
  const disputed = new Set(duplicates.flat());
  const candidates = [];
  const buyerFallback = [];
  const geographyReview = [];
  const suppressed = [];
  const operations = [];
  const checkpoint = new Date(now).toISOString();
  for (const [id, source] of sources) {
    const notice = notices.get(id);
    if (!notice || !notice.competition || disputed.has(id)) continue;
    const previous = existing.get(id);
    if (superseded.has(noticeIdentity(notice))) {
      suppressed.push(id);
      if (previous?.deadlines.length) {
        operations.push({
          kind: "suppress",
          publication_number: previous.publication_number,
          expected: previous,
          patch: { deadlines: [] },
        });
      }
      continue;
    }
    // ALL contributes correction evidence, but an inactive hit cannot become visible.
    if (source.cohorts.every((cohort) => cohort === "all")) continue;
    const lots = classify(notice, now);
    const matched = lots.filter((lot) => lot.basis === "performance");
    const fallback = lots.filter((lot) => lot.basis === "buyer");
    const conflictingLots = notice.lots.filter(inconsistentPlace).map((
      { id, places },
    ) => ({ id, places }));
    if (
      conflictingLots.length ||
      (lots.length && !matched.length && !fallback.length)
    ) {
      geographyReview.push({
        id,
        cohorts: source.cohorts,
        lots,
        conflictingLots,
      });
    }
    if (fallback.length) {
      buyerFallback.push({ id, cohorts: source.cohorts, lots: fallback });
    }
    if (!matched.length) continue;
    const row = toRow(source.row, checkpoint);
    if (!deadlineUtc(row.publication_date)) {
      throw new Error("Invalid publication date: " + id);
    }
    const cpv = [
      ...new Set(
        matched.flatMap((lot) => [...lot.mainCpv, ...lot.additionalCpv]),
      ),
    ].sort();
    const deadlines = [
      ...new Set(
        matched.flatMap((lot) =>
          Object.values(lot.deadlines).filter((value): value is string =>
            !!value
          )
        ),
      ),
    ].sort();
    const proposed = { id, cohorts: source.cohorts, lots: matched, deadlines };
    candidates.push(proposed);
    if (previous?.review_status === "excluded") continue;
    if (previous) {
      const currentTimes = [
        ...new Set(previous.deadlines.map((deadline) => Date.parse(deadline))),
      ].sort();
      const nextTimes = deadlines.map((deadline) => Date.parse(deadline))
        .sort();
      const currentCpv = [...new Set(previous.cpv_codes)].sort();
      if (
        JSON.stringify(currentTimes) === JSON.stringify(nextTimes) &&
        JSON.stringify(currentCpv) === JSON.stringify(cpv)
      ) continue;
      operations.push({
        kind: "update",
        publication_number: previous.publication_number,
        expected: previous,
        patch: { deadlines, cpv_codes: cpv },
      });
    } else {operations.push({
        kind: "insert",
        row: {
          ...row,
          publication_number: id,
          source_url: "https://ted.europa.eu/da/notice/-/detail/" + id,
          deadlines,
          cpv_codes: cpv,
        },
      });}
  }
  const active = snapshot.sets.active?.rows ?? [];
  const activeRows = active.map((row) => toRow(row, checkpoint));
  const coreNotices = activeRows.filter((row) =>
    notices.has(publicationKey(row.publication_number))
  );
  const comparison = xmlComparison(coreNotices, notices, now);
  const missing = [...sources.keys()].filter((id) => !notices.has(id)).map((
    id,
  ) => ({
    id,
    cohorts: sources.get(id)!.cohorts,
    reason: unavailable[id] ?? "missing XML",
  }));
  // Only XML with a validated legacy identity is eligible for manual review.
  // An old publication date, download failure or parser error is not proof.
  const legacyManualReview = missing.filter(({ id }) =>
    confirmedLegacy.has(id)
  );
  const unresolvedXml = missing.filter(({ id }) => !confirmedLegacy.has(id));
  const commonBlockers = [
    ...(errors.length ? ["incomplete search cohorts"] : []),
    ...(duplicates.length ? ["duplicate XML identities"] : []),
    ...(geographyReview.some(({ lots }) => lots.some((lot) => lot.conflict))
      ? ["conflicting location needs review"]
      : []),
  ];
  const eformsReviewBlockers = [
    ...commonBlockers,
    ...(unresolvedXml.length ? ["unresolved XML"] : []),
  ];
  // The full write plan still requires all evidence, including legacy review.
  const blockers = [
    ...commonBlockers,
    ...(missing.length ? ["unavailable or invalid XML"] : []),
    ...(!baseline ? ["missing staging baseline"] : []),
  ];
  return {
    asOf: checkpoint,
    coverage: {
      expected: sources.size,
      parsed: sources.size - missing.length,
      missing,
      legacyManualReview,
      unresolvedXml,
      incompleteCohorts: errors,
    },
    comparison: {
      evaluated: active.length,
      paired: coreNotices.length,
      oldOpen:
        activeRows.filter((row) =>
          row.deadlines.some((date) => Date.parse(date) > now)
        ).length,
      receiptOpen:
        active.filter((row) =>
          toRow(row, checkpoint, true).deadlines.some((date) =>
            Date.parse(date) > now
          )
        ).length,
      pairedXmlOpen: comparison.after,
      futureIds: comparison.futureIds,
      added: comparison.added,
      removed: comparison.removed,
    },
    candidates,
    buyerFallback,
    geographyReview,
    suppressed,
    duplicates,
    // This is an internal review list, not a publication or staging write plan.
    eformsReview: {
      readyForManualReview: eformsReviewBlockers.length === 0,
      productionReady: false,
      blockers: eformsReviewBlockers,
      candidateIds: eformsReviewBlockers.length
        ? []
        : candidates.filter(({ id }) =>
          existing.get(id)?.review_status !== "excluded"
        ).map(({ id }) => id),
    },
    writePlan: {
      applied: false,
      validUntil: new Date(now + 26 * 60 * 60 * 1000).toISOString(),
      releaseReady: blockers.length === 0,
      blockers,
      operations: baseline ? operations : [],
      visibility: blockers.length
        ? []
        : candidates.filter(({ id }) =>
          existing.get(id)?.review_status === "verified"
        ).map(({ id, deadlines }) => ({ id, deadlines })),
    },
  };
}

async function sha256(data: Uint8Array<ArrayBuffer>) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function readNotices(ids: Iterable<string>, directory: string) {
  const notices = new Map<string, TedXmlNotice>();
  const unavailable: Record<string, string> = {};
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  const xmlHashes: Record<string, string> = {};
  const legacyDeadlines: Record<string, string> = {};
  const confirmedLegacy = new Set<string>();
  for (const id of ids) {
    try {
      const raw = await Deno.readFile(directory + "/" + id + ".xml");
      bytes += raw.byteLength;
      xmlHashes[id] = await sha256(raw);
      const document = decoder.decode(raw);
      if (/<(?:[\w.-]+:)?TED_EXPORT[\s>]/.test(document.slice(0, 4096))) {
        const deadline = legacyTenderDeadline(document, id);
        if (deadline) legacyDeadlines[id] = deadline;
        confirmedLegacy.add(id);
        unavailable[id] = "legacy tender needs manual amendment review";
        continue;
      }
      const notice = parseTedXml(document);
      if (notice.publication !== id) {
        throw new Error("XML publication number mismatch");
      }
      notices.set(id, notice);
    } catch (error) {
      unavailable[id] = error instanceof Deno.errors.NotFound
        ? "missing XML"
        : error instanceof Error
        ? error.message
        : String(error);
    }
  }
  return {
    notices,
    unavailable,
    bytes,
    legacyDeadlines,
    confirmedLegacy,
    xmlHashes,
  };
}

if (import.meta.main) {
  const [snapshotPath, xmlDirectory, baselinePath] = Deno.args;
  if (!snapshotPath || !xmlDirectory) {
    throw new Error("Usage: batch.ts SEARCH_JSON XML_CACHE [STAGING_JSON]");
  }
  const started = performance.now();
  const input = await Deno.readFile(snapshotPath);
  const snapshot: Snapshot = JSON.parse(new TextDecoder().decode(input));
  const { sources } = snapshotRows(snapshot);
  const {
    notices,
    unavailable,
    bytes,
    legacyDeadlines,
    confirmedLegacy,
    xmlHashes,
  } = await readNotices(sources.keys(), xmlDirectory);
  const baseline: Baseline | undefined = baselinePath
    ? JSON.parse(await Deno.readTextFile(baselinePath))
    : undefined;
  const report = buildBatch(
    snapshot,
    notices,
    unavailable,
    baseline,
    confirmedLegacy,
  );
  console.log(
    JSON.stringify(
      {
        ...report,
        legacyDeadlines,
        inputs: { searchSha256: await sha256(input), xmlSha256: xmlHashes },
        metrics: {
          xmlBytes: bytes,
          milliseconds: Math.round(performance.now() - started),
          rssMiB: Math.round(Deno.memoryUsage().rss / 1024 ** 2),
        },
      },
      null,
      2,
    ),
  );
}
