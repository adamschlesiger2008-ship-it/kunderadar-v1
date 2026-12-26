import {
  noticeIdentity,
  parseTedXml,
  publicationKey,
  submissionDeadlines,
  supersededNotices,
  type TedXmlNotice,
} from "./ted-xml.ts";

const SEARCH_URL = "https://api.ted.europa.eu/v3/notices/search";
const MAX_XML_BYTES = 8 * 1024 * 1024;
const FIELDS = [
  "publication-number",
  "notice-title",
  "buyer-name",
  "form-type",
  "publication-date",
  "classification-cpv",
  "deadline",
  "deadline-receipt-request",
];

export type SearchNotice = {
  "publication-number"?: unknown;
  "publication-date"?: unknown;
  "notice-title"?: Partial<Record<"dan" | "eng", string>>;
  "classification-cpv"?: unknown;
  deadline?: unknown;
  "deadline-receipt-request"?: unknown;
};

type Dependencies = {
  env: (name: string) => string | undefined;
  fetch: typeof fetch;
  now: () => number;
};

function response(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function stringsMatching(
  values: unknown,
  matches: (value: string) => boolean,
): string[] {
  return Array.isArray(values)
    ? [
      ...new Set(values.filter((value): value is string =>
        typeof value === "string" && matches(value)
      )),
    ]
    : [];
}

export function toRow(
  notice: SearchNotice,
  start: string,
  useReceiptField = false,
) {
  const id = notice["publication-number"];
  const date = notice["publication-date"];
  const published = typeof date === "string" ? date.slice(0, 10) : "";
  if (
    typeof id !== "string" || !/^\d+-\d{4}$/.test(id) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(published)
  ) {
    throw new Error("Invalid notice identity");
  }
  return {
    publication_number: id,
    title: notice["notice-title"]?.dan ?? notice["notice-title"]?.eng ?? null,
    publication_date: published,
    cpv_codes: stringsMatching(
      notice["classification-cpv"],
      (code) => /^\d{8}$/.test(code),
    ),
    deadlines: stringsMatching(
      useReceiptField ? notice["deadline-receipt-request"] : notice.deadline,
      (date) =>
        /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(date) &&
        Number.isFinite(Date.parse(date)),
    ),
    source_url: "https://ted.europa.eu/da/notice/-/detail/" + id,
    raw_notice: notice,
    last_seen_at: start,
    review_status: "pending",
  };
}

type Row = ReturnType<typeof toRow>;

async function search(deps: Dependencies, now: number): Promise<Row[]> {
  const start = new Date(now).toISOString();
  const date = new Date(now - 90 * 86_400_000).toISOString().slice(0, 10)
    .replaceAll("-", "");
  const query =
    "place-of-performance = DNK AND form-type = competition AND publication-date >= " +
    date;
  const rows = new Map<string, Row>();
  let total = -1;
  const searchBudget = AbortSignal.timeout(90_000);
  for (let page = 1; page <= 30; page++) {
    const result = await deps.fetch(SEARCH_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        query,
        fields: FIELDS,
        page,
        limit: 250,
        scope: "ACTIVE",
        paginationMode: "PAGE_NUMBER",
      }),
      signal: AbortSignal.any([searchBudget, AbortSignal.timeout(15_000)]),
    });
    if (!result.ok) throw new Error("TED HTTP " + result.status);
    const data = await result.json();
    if (
      data.timedOut === true || !Array.isArray(data.notices) ||
      !Number.isInteger(data.totalNoticeCount)
    ) {
      throw new Error("Invalid TED response");
    }
    if (total !== -1 && total !== data.totalNoticeCount) {
      throw new Error("Changing result count");
    }
    total = data.totalNoticeCount;
    for (const notice of data.notices) {
      const row = toRow(notice, start);
      const key = publicationKey(row.publication_number);
      if (rows.has(key)) throw new Error("Duplicate TED publication number");
      rows.set(key, row);
    }
    if (rows.size >= total || !data.notices.length) break;
  }
  if (rows.size !== total || total === 0) {
    throw new Error("Incomplete or empty result set");
  }
  return [...rows.values()];
}

async function readXmlSnapshot(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Missing XML snapshot");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let body = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_XML_BYTES) {
        throw new Error("XML snapshot exceeds size limit");
      }
      body += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    await reader.cancel();
    throw error;
  } finally {
    reader.releaseLock();
  }
  const input: unknown = JSON.parse(body + decoder.decode());
  if (
    !Array.isArray(input) || !input.length || input.length > 100 ||
    !input.every((entry): entry is string => typeof entry === "string")
  ) {
    throw new Error("Expected an array of 1–100 XML documents");
  }
  const snapshot = new Map<string, TedXmlNotice>();
  for (const xml of input) {
    const notice = parseTedXml(xml);
    if (snapshot.has(notice.publication)) {
      throw new Error("Duplicate XML publication number");
    }
    snapshot.set(notice.publication, notice);
  }
  return snapshot;
}

export function xmlComparison(
  rows: Row[],
  xml: Map<string, TedXmlNotice>,
  now: number,
) {
  const replacements = supersededNotices(xml.values());
  const hasFutureDeadline = (row: Row) =>
    row.deadlines.some((deadline) => Date.parse(deadline) > now);
  const added: string[] = [];
  const removed: string[] = [];
  let covered = 0;
  const futureIds: string[] = [];
  const changes = [];
  let before = 0;
  let after = 0;
  for (const row of rows) {
    const notice = xml.get(publicationKey(row.publication_number));
    const previous = hasFutureDeadline(row);
    let current = previous;
    if (notice) {
      covered++;
      const superseded = replacements.has(noticeIdentity(notice));
      const amended = {
        ...row,
        cpv_codes: notice.cpv.length ? notice.cpv : row.cpv_codes,
        deadlines: notice.competition && !superseded
          ? [
            ...new Set(
              notice.lots.flatMap(submissionDeadlines),
            ),
          ]
          : [],
      };
      current = hasFutureDeadline(amended);
      const oldTimes = new Set(
        row.deadlines.map((deadline) => Date.parse(deadline)),
      );
      const newTimes = new Set(
        amended.deadlines.map((deadline) => Date.parse(deadline)),
      );
      const oldCpv = new Set(row.cpv_codes);
      if (
        oldTimes.size !== newTimes.size || [...newTimes].some((time) =>
          !oldTimes.has(time)
        ) ||
        oldCpv.size !== amended.cpv_codes.length ||
        amended.cpv_codes.some((code) => !oldCpv.has(code))
      ) {
        changes.push({
          publicationNumber: row.publication_number,
          reason: superseded
            ? "superseded"
            : notice.competition
            ? "lot data"
            : "not a competition",
          deadlines: amended.deadlines,
          cpvCodes: amended.cpv_codes,
        });
      }
    }
    before += Number(previous);
    after += Number(current);
    if (current) futureIds.push(row.publication_number);
    if (current && !previous) added.push(row.publication_number);
    if (!current && previous) removed.push(row.publication_number);
  }
  return {
    ok: true,
    mode: "XML snapshot dry run",
    evaluated: rows.length,
    xmlCovered: covered,
    before,
    after,
    added,
    removed,
    futureIds,
    changes,
  };
}

export function createTedImport(deps: Dependencies) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") {
      return response({ error: "POST required" }, 405);
    }
    let key: string | undefined;
    try {
      key = JSON.parse(deps.env("SUPABASE_SECRET_KEYS") || "{}").ted_import;
    } catch {
      return response({ error: "Server configuration" }, 503);
    }
    if (
      typeof key !== "string" || !key.startsWith("sb_secret_") ||
      request.headers.get("apikey") !== key
    ) {
      return response({ error: "Forbidden" }, 403);
    }
    const now = deps.now();
    const dryRun = new URL(request.url).searchParams.get("dry_run");
    if (dryRun !== null && dryRun !== "1" && dryRun !== "receipt") {
      return response({ error: "Invalid dry_run" }, 400);
    }
    let xml: Map<string, TedXmlNotice> | undefined;
    if (dryRun === "1") {
      try {
        xml = await readXmlSnapshot(request);
      } catch {
        return response({ error: "Invalid TED XML snapshot" }, 400);
      }
    }
    try {
      let rows = await search(deps, now);
      const useReceiptField = deps.env("TED_USE_RECEIPT_DEADLINES") === "true";
      if (dryRun === "receipt" || useReceiptField) {
        const receiptRows = rows.map((row) =>
          toRow(row.raw_notice, row.last_seen_at, true)
        );
        if (dryRun === "receipt") {
          const count = (data: Row[]) =>
            data.filter((row) =>
              row.deadlines.some((deadline) => Date.parse(deadline) > now)
            ).length;
          return response({
            ok: true,
            mode: "receipt deadline dry run",
            evaluated: rows.length,
            before: count(rows),
            after: count(receiptRows),
          });
        }
        if (!xml) {
          if (!receiptRows.some((row) => row.deadlines.length)) {
            throw new Error(
              "Missing TED receipt deadlines in entire result set",
            );
          }
          rows = receiptRows;
        }
      }
      if (xml) return response(xmlComparison(rows, xml, now));

      // A production dry-run deployment must never write to staging by default.
      // Explicit write permission is separate from the receipt-deadline feature flag.
      if (deps.env("TED_ENABLE_STAGING_WRITES") !== "true") {
        return response({
          error: "Staging writes disabled; use dry_run=receipt or dry_run=1",
        }, 409);
      }

      const url = deps.env("SUPABASE_URL") +
        "/rest/v1/kr_ted_notices?on_conflict=publication_number";
      const result = await deps.fetch(url, {
        method: "POST",
        headers: {
          apikey: key,
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates,return=minimal,missing=default",
        },
        body: JSON.stringify(rows),
        signal: AbortSignal.timeout(30_000),
      });
      if (!result.ok) throw new Error("Database HTTP " + result.status);
      return response({
        ok: true,
        imported: rows.length,
        withFutureDeadline: rows.filter((row) =>
          row.deadlines.some((d) =>
            Date.parse(d) > deps.now()
          )
        ).length,
        mode: "internal staging",
      });
    } catch (error) {
      console.error(
        "TED import failed",
        error instanceof Error ? error.message : "Unknown error",
      );
      return response({ error: "Import failed; see function logs" }, 502);
    }
  };
}
