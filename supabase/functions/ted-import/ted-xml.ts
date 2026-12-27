import { SaxesParser } from "saxes";

const UBL = "urn:oasis:names:specification:ubl:schema:xsd:";
const CAC = UBL + "CommonAggregateComponents-2";
const CBC = UBL + "CommonBasicComponents-2";
const EXT = UBL + "CommonExtensionComponents-2";
const EF = "http://data.europa.eu/p27/";
const EFAC = EF + "eforms-ubl-extension-aggregate-components/1";
const EFBC = EF + "eforms-ubl-extension-basic-components/1";
const EFEXT = EF + "eforms-ubl-extensions/1";

type Element = {
  local: string;
  uri: string;
  text: string;
  attrs: Record<string, string>;
  children: Element[];
};

function parseTree(xml: string): Element {
  const document: Element = {
    local: "",
    uri: "",
    text: "",
    attrs: {},
    children: [],
  };
  const stack = [document];
  const parser = new SaxesParser({ xmlns: true });
  parser.on("doctype", () => {
    throw new Error("DOCTYPE is unsupported");
  });
  parser.on("opentag", (tag) => {
    if (stack.length > 64) throw new Error("XML nesting limit exceeded");
    const el: Element = {
      local: tag.local,
      uri: tag.uri,
      text: "",
      attrs: Object.fromEntries(
        Object.values(tag.attributes).filter((attr) => !attr.uri)
          .map((attr) => [attr.local, attr.value]),
      ),
      children: [],
    };
    stack.at(-1)!.children.push(el);
    stack.push(el);
  });
  const append = (value: string) => {
    stack.at(-1)!.text += value;
  };
  parser.on("text", append);
  parser.on("cdata", append);
  parser.on("closetag", () => {
    stack.pop();
  });
  parser.write(xml).close();
  return document.children[0];
}

type Name = [string, string];
function findAll(el: Element | undefined, ...path: Name[]): Element[] {
  return path.reduce(
    (parents, [uri, local]) =>
      parents.flatMap((parent) =>
        parent.children.filter((child) =>
          child.uri === uri && child.local === local
        )
      ),
    el ? [el] : [],
  );
}
const find = (el: Element | undefined, ...path: Name[]) =>
  findAll(el, ...path)[0];
const value = (el: Element | undefined, ...path: Name[]) =>
  find(el, ...path)?.text.trim() || undefined;
const values = (el: Element | undefined, ...path: Name[]) =>
  findAll(el, ...path).map((child) => child.text.trim()).filter(Boolean);
const unique = <T>(items: T[]) => [...new Set(items)];

const copenhagen = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Copenhagen",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export function deadlineUtc(date?: string, time?: string): string | undefined {
  const dateParts = /^(\d{4}-\d{2}-\d{2})(Z|[+-]\d{2}:\d{2})?$/.exec(
    date ?? "",
  );
  const timeParts = /^(\d{2}:\d{2}:\d{2})(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/.exec(
    time ?? "23:59:59",
  );
  if (!dateParts || !timeParts) return;
  const wall = dateParts[1] + "T" + timeParts[1];
  const fraction = timeParts[2] ?? "";
  const civil = Date.parse(wall + "Z");
  if (
    !Number.isFinite(civil) ||
    new Date(civil).toISOString().slice(0, 19) !== wall
  ) return;
  const explicitOffset = timeParts[3] ?? dateParts[2];
  if (explicitOffset) {
    const instant = Date.parse(wall + fraction + explicitOffset);
    return Number.isFinite(instant)
      ? new Date(instant).toISOString()
      : undefined;
  }
  // Sample both sides of any Copenhagen DST transition. Earlier instant wins
  // when the local clock repeats, consistent with the Python reference.
  const day = 86_400_000;
  const offsets = [civil - day, civil + day].map((instant) =>
    Date.parse(copenhagen.format(instant).replace(" ", "T") + "Z") - instant
  );
  for (
    const candidate of offsets.map((offset) => civil - offset).sort((a, b) =>
      a - b
    )
  ) {
    if (copenhagen.format(candidate).replace(" ", "T") === wall) {
      return new Date(candidate + Number(fraction.slice(1, 4).padEnd(3, "0")))
        .toISOString();
    }
  }
}

export function publicationKey(id: string): string {
  if (!/^\d{1,8}-\d{4}$/.test(id)) {
    throw new Error("Invalid XML publication number");
  }
  return id.replace(/^0+(?=\d)/, "");
}

function geography(address: Element | undefined) {
  return {
    nuts: values(address, [CBC, "CountrySubentityCode"]),
    countries: values(address, [CAC, "Country"], [CBC, "IdentificationCode"]),
  };
}

function projectFields(project: Element | undefined) {
  function cpv(kind: string) {
    return values(project, [CAC, kind], [CBC, "ItemClassificationCode"])
      .map((code) => code.replace(/-\d$/, "")).filter((code) =>
        /^\d{8}$/.test(code)
      );
  }
  return {
    mainCpv: cpv("MainCommodityClassification"),
    additionalCpv: cpv("AdditionalCommodityClassification"),
    places: findAll(project, [CAC, "RealizedLocation"], [CAC, "Address"])
      .map(geography).filter((place) =>
        place.nuts.length || place.countries.length
      ),
  };
}

export function parseTedXml(xml: string) {
  const root = parseTree(xml);
  const supported = [
    "ContractNotice",
    "ContractAwardNotice",
    "PriorInformationNotice",
  ];
  if (
    !root || !supported.includes(root.local) ||
    root.uri !== UBL + root.local + "-2"
  ) {
    throw new Error("Unsupported TED XML root");
  }
  const extension = find(root, [EXT, "UBLExtensions"], [EXT, "UBLExtension"], [
    EXT,
    "ExtensionContent",
  ], [EFEXT, "EformsExtension"]);
  const publication = value(extension, [EFAC, "Publication"], [
    EFBC,
    "NoticePublicationID",
  ]);
  const id = value(root, [CBC, "ID"]);
  const version = value(root, [CBC, "VersionID"]);
  if (!publication || !id || !version) {
    throw new Error("Incomplete TED XML identity");
  }
  const changed = value(extension, [EFAC, "Changes"], [
    EFBC,
    "ChangedNoticeIdentifier",
  ]);
  const prior = /^(.+)-(\d+)$/.exec(changed ?? "");
  const organizations = new Map(
    findAll(extension, [EFAC, "Organizations"], [EFAC, "Organization"], [
      EFAC,
      "Company",
    ])
      .map((company) =>
        [
          value(company, [CAC, "PartyIdentification"], [CBC, "ID"]),
          geography(find(company, [CAC, "PostalAddress"])),
        ] as const
      ),
  );
  const buyers = findAll(root, [CAC, "ContractingParty"]).map((buyer) => {
    const id = value(buyer, [CAC, "Party"], [CAC, "PartyIdentification"], [
      CBC,
      "ID",
    ]);
    return id ? organizations.get(id) : undefined;
  });
  const project = projectFields(find(root, [CAC, "ProcurementProject"]));
  const lots = findAll(root, [CAC, "ProcurementProjectLot"]).map((lot) => {
    const fields = projectFields(find(lot, [CAC, "ProcurementProject"]));
    const process = find(lot, [CAC, "TenderingProcess"]);
    const expiry = (period: Element | undefined) =>
      deadlineUtc(
        value(period, [CBC, "EndDate"]),
        value(period, [CBC, "EndTime"]),
      );
    const deadline = expiry(
      find(process, [CAC, "TenderSubmissionDeadlinePeriod"]),
    );
    const participationDeadline = expiry(
      find(process, [CAC, "ParticipationRequestReceptionPeriod"]),
    );
    const expressionDeadline = expiry(
      find(
        process,
        [EXT, "UBLExtensions"],
        [EXT, "UBLExtension"],
        [EXT, "ExtensionContent"],
        [EFEXT, "EformsExtension"],
        [EFAC, "InterestExpressionReceptionPeriod"],
      ),
    );
    const dps = findAll(process, [CAC, "ContractingSystem"], [
      CBC,
      "ContractingSystemTypeCode",
    ])
      .some((code) =>
        code.attrs.listName === "dps-usage" &&
        ["dps-list", "dps-nlist"].includes(code.text.trim())
      );
    const places = fields.places.length ? fields.places : project.places;
    return {
      id: value(lot, [CBC, "ID"]),
      mainCpv: fields.mainCpv.length ? fields.mainCpv : project.mainCpv,
      additionalCpv: fields.additionalCpv.length
        ? fields.additionalCpv
        : project.additionalCpv,
      places,
      nuts: unique(places.flatMap((place) => place.nuts)),
      deadline,
      participationDeadline,
      expressionDeadline,
      dps,
    };
  });
  return {
    publication: publicationKey(publication),
    id,
    version,
    replaces: prior ? { id: prior[1], version: prior[2] } : undefined,
    competition:
      find(root, [CBC, "NoticeTypeCode"])?.attrs.listName === "competition",
    cpv: unique(
      [project, ...lots].flatMap((
        fields,
      ) => [...fields.mainCpv, ...fields.additionalCpv]),
    ),
    buyers,
    lots,
  };
}

export type TedXmlNotice = ReturnType<typeof parseTedXml>;

type Geography = ReturnType<typeof geography>;

export function geographicBasis(
  lot: TedXmlNotice["lots"][number],
  buyers: TedXmlNotice["buyers"],
  prefix = "DK",
): "performance" | "buyer" | "none" {
  if (!/^DK(?:[0-9A-Z]{0,3})$/.test(prefix)) return "none";
  function matches(place: Geography) {
    if (place.countries.length && !place.countries.includes("DNK")) {
      return false;
    }
    return place.nuts.length
      ? place.nuts.some((location) => location.startsWith(prefix))
      : prefix === "DK" && place.countries.includes("DNK");
  }
  if (lot.places.length) {
    return lot.places.some(matches) ? "performance" : "none";
  }
  return buyers.length && buyers.every((buyer) => buyer && matches(buyer))
    ? "buyer"
    : "none";
}

export function submissionDeadlines(
  lot: TedXmlNotice["lots"][number],
): string[] {
  return [lot.deadline, lot.participationDeadline, lot.expressionDeadline]
    .filter((date): date is string => date !== undefined);
}

export function noticeIdentity(
  notice: Pick<TedXmlNotice, "id" | "version">,
): string {
  return JSON.stringify([
    notice.id,
    notice.version.replace(/^0+(?=[0-9])/, ""),
  ]);
}

export function supersededNotices(
  notices: Iterable<TedXmlNotice>,
): Set<string> {
  const identities = new Set<string>();
  for (const notice of notices) {
    if (!notice.competition || !notice.replaces) continue;
    const replaced = noticeIdentity(notice.replaces);
    if (replaced !== noticeIdentity(notice)) identities.add(replaced);
  }
  return identities;
}

/** Archived TED forms are surfaced for review, since F14 amendments need resolving separately. */
export function legacyTenderDeadline(
  xml: string,
  expectedPublication: string,
): string | undefined {
  const root = parseTree(xml);
  const namespace = root.uri;
  // These two historical namespaces occur in official 2017/2018 TED packs.
  // They may contribute identity/deadline evidence for manual review only.
  const legacyNamespace =
    /^http:\/\/publications\.europa\.eu\/resource\/schema\/ted\/R2\.0\.\d+\/publication$/
      .test(namespace) ||
    namespace ===
      "http://formex.publications.europa.eu/ted/schema/export/R2.0.9.S01.E01" ||
    namespace === "ted/R2.0.9.S02/publication";
  if (root.local !== "TED_EXPORT" || !legacyNamespace) {
    throw new Error("Unsupported legacy XML format");
  }
  const coded = find(root, [namespace, "CODED_DATA_SECTION"]);
  const reference = value(coded, [namespace, "NOTICE_DATA"], [
    namespace,
    "NO_DOC_OJS",
  ]);
  const id = /^(\d{4})\/S \d+-([0-9]{1,8})$/.exec(reference ?? "");
  if (!id || publicationKey(id[2] + "-" + id[1]) !== expectedPublication) {
    throw new Error("Legacy XML publication number mismatch");
  }
  const forms = find(root, [namespace, "FORM_SECTION"]);
  const dates = forms?.children.flatMap((form) => {
    if (!/^F(?:02|05)_2014$/.test(form.local) || form.uri !== namespace) {
      return [];
    }
    const procedure = find(form, [namespace, "PROCEDURE"]);
    const time = value(procedure, [namespace, "TIME_RECEIPT_TENDERS"]);
    const date = deadlineUtc(
      value(procedure, [namespace, "DATE_RECEIPT_TENDERS"]),
      time && /^\d{2}:\d{2}$/.test(time) ? time + ":00" : time,
    );
    return date ? [date] : [];
  }) ?? [];
  const uniqueDates = [...new Set(dates)];
  return uniqueDates.length === 1 ? uniqueDates[0] : undefined;
}
