"""
KundeRadar: reference-parser og matchlogik for TED/eForms (UBL) notices.
Kun standardbibliotek (Python 3.9+). Testet mod de ni TED-filer fra 3. dec. 2026 (se test_kunderadar_ted.py).
Rører ikke database eller netværk.
"""
import datetime as dt
import re
import xml.etree.ElementTree as ET
from zoneinfo import ZoneInfo

CPH = ZoneInfo("Europe/Copenhagen")
NS = {
    "cbc": "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",
    "cac": "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2",
    "ext": "urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2",
    "efac": "http://data.europa.eu/p27/eforms-ubl-extension-aggregate-components/1",
    "efbc": "http://data.europa.eu/p27/eforms-ubl-extension-basic-components/1",
    "efext": "http://data.europa.eu/p27/eforms-ubl-extensions/1",
}
EXT = "ext:UBLExtensions/ext:UBLExtension/ext:ExtensionContent/efext:EformsExtension"


def _t(el, path):
    """tekst fra første element på stien, eller None"""
    if el is None:
        return None
    x = el.find(path, NS)
    return x.text.strip() if x is not None and x.text and x.text.strip() else None


def _all(el, path):
    return [x.text.strip() for x in el.findall(path, NS) if x.text and x.text.strip()]


def parse_dt(date_s, time_s=None):
    """
    eForms-datoer ser ud som '2027-01-11+00:00', '2026-10-14Z' eller '2026-12-03+01:00'.
    Tider som '08:00:00+00:00'. Returnerer tidszone-bevidst datetime i Europe/Copenhagen.
    Mangler klokkeslæt, bruges slutningen af dagen (ANTAGELSE).
    """
    if not date_s:
        return None
    d = date_s[:10]
    d_off = date_s[10:] or None
    if time_s:
        base = time_s[:8]
        off = time_s[8:] or d_off or ""
    else:
        base, off = "23:59:59", d_off or ""
    off = "+00:00" if off == "Z" else off
    try:
        t = dt.datetime.fromisoformat(f"{d}T{base}{off}")
    except ValueError:
        return None
    return (t if t.tzinfo else t.replace(tzinfo=CPH)).astimezone(CPH)


def parse_amount(s):
    try:
        return float(s) if s is not None else None
    except ValueError:
        return None


def duration_months(el):
    d = el.find("cac:ProcurementProject/cac:PlannedPeriod/cbc:DurationMeasure", NS) if el is not None else None
    if d is None or not d.text:
        return None
    n, u = parse_amount(d.text), d.attrib.get("unitCode", "")
    if n is None:
        return None
    return {"MONTH": n, "YEAR": n * 12, "DAY": n / 30, "WEEK": n / 4.345}.get(u)


def _project_info(proj):
    """felter, der kan stå både på notice-niveau og i et lot"""
    if proj is None:
        return {"title": None, "cpv_main": [], "cpv_add": [], "nuts": [], "value": None, "currency": None}
    val = proj.find("cac:RequestedTenderTotal/cbc:EstimatedOverallContractAmount", NS)
    return {
        "title": _t(proj, "cbc:Name"),
        "cpv_main": _all(proj, "cac:MainCommodityClassification/cbc:ItemClassificationCode"),
        "cpv_add": _all(proj, "cac:AdditionalCommodityClassification/cbc:ItemClassificationCode"),
        "nuts": _all(proj, "cac:RealizedLocation/cac:Address/cbc:CountrySubentityCode"),
        "value": parse_amount(val.text) if val is not None else None,
        "currency": val.attrib.get("currencyID") if val is not None else None,
    }


def parse_notice(xml_bytes):
    root = ET.fromstring(xml_bytes)
    ext = root.find(EXT, NS)
    n = {
        "root": root.tag.split("}")[-1],  # ContractNotice | ContractAwardNotice | PriorInformationNotice
        "notice_id": _t(root, "cbc:ID"),
        "procedure_id": _t(root, "cbc:ContractFolderID"),  # mangler på forhåndsmeddelelser (pin-*)
        "notice_type": _t(root, "cbc:NoticeTypeCode"),
        "notice_type_list": (root.find("cbc:NoticeTypeCode", NS).attrib.get("listName") if root.find("cbc:NoticeTypeCode", NS) is not None else None),
        "subtype": _t(ext, "efac:NoticeSubType/cbc:SubTypeCode"),
        "version_id": _t(root, "cbc:VersionID"),
        "sdk": _t(root, "cbc:CustomizationID"),
        "language": _t(root, "cbc:NoticeLanguageCode"),
        "issued_at": parse_dt(_t(root, "cbc:IssueDate"), _t(root, "cbc:IssueTime")),
        "publication_id": _t(ext, "efac:Publication/efbc:NoticePublicationID"),
        "publication_date": (_t(ext, "efac:Publication/efbc:PublicationDate") or "")[:10] or None,
        "supersedes_notice_id": None,
        "supersedes_version": None,
        "change_reason": _t(ext, "efac:Changes/efac:ChangeReason/efbc:ReasonDescription"),
    }
    ch = _t(ext, "efac:Changes/efbc:ChangedNoticeIdentifier")
    if ch and re.match(r"^(.+)-(\d+)$", ch):
        n["supersedes_notice_id"], n["supersedes_version"] = re.match(r"^(.+)-(\d+)$", ch).groups()

    # organisationer (id'et har IKKE altid schemeName: brug bare cbc:ID)
    orgs = {}
    for c in (ext.findall("efac:Organizations/efac:Organization/efac:Company", NS) if ext is not None else []):
        oid = _t(c, "cac:PartyIdentification/cbc:ID")
        orgs[oid] = {
            "name": _t(c, "cac:PartyName/cbc:Name"),
            "nuts": _t(c, "cac:PostalAddress/cbc:CountrySubentityCode"),
            "company_id": _t(c, "cac:PartyLegalEntity/cbc:CompanyID"),
        }
    buyer_ids = []
    for cp in root.findall("cac:ContractingParty", NS):
        i = _t(cp, "cac:Party/cac:PartyIdentification/cbc:ID")
        if i:
            buyer_ids.append(i)
    n["buyers"] = [{"org_id": i, **orgs.get(i, {})} for i in buyer_ids]

    proj = _project_info(root.find("cac:ProcurementProject", NS))
    n["project"] = proj

    lots = []
    for lot in root.findall("cac:ProcurementProjectLot", NS):
        lp = lot.find("cac:ProcurementProject", NS)
        info = _project_info(lp)
        dl = lot.find("cac:TenderingProcess/cac:TenderSubmissionDeadlinePeriod", NS)
        fw = [x.text for x in lot.findall("cac:TenderingProcess/cac:ContractingSystem/cbc:ContractingSystemTypeCode", NS)
              if x.attrib.get("listName") == "framework-agreement"]
        lots.append({
            "lot_id": _t(lot, "cbc:ID"),
            "title": info["title"],
            "deadline_at": parse_dt(_t(dl, "cbc:EndDate"), _t(dl, "cbc:EndTime")) if dl is not None else None,
            "cpv_main": info["cpv_main"] or proj["cpv_main"],           # arv fra notice hvis lot mangler
            "cpv_add": info["cpv_add"] or proj["cpv_add"],
            "nuts": info["nuts"] or proj["nuts"],                         # arv fra notice hvis lot mangler
            "value": info["value"],                                       # arves IKKE (se afsnit 6)
            "currency": info["currency"],
            "duration_months": duration_months(lot),
            "framework": fw[0] if fw else None,
            "documents_url": _t(lot, "cac:TenderingTerms/cac:CallForTendersDocumentReference/cac:Attachment/cac:ExternalReference/cbc:URI"),
        })
    n["lots"] = lots
    return n


# ---------------------------------------------------------------- matchlogik
def cpv_norm(code):
    """'90512000' -> '90512', '33000000' -> '33'. Fjerner kontrolciffer ('-7') og afsluttende nuller."""
    if not isinstance(code, str) or not re.fullmatch(r"[0-9]{2,8}(?:-[0-9])?", code.strip()):
        return ""
    d = code.strip().split("-")[0]
    if not d.strip("0"):
        return ""
    s = d.rstrip("0")
    return s if len(s) >= 2 else d[:2]


def cpv_strength(profile_codes, lot):
    """
    0 = ingen match. Ellers 1 (2 cifre), 2 (3), 3 (4), 4 (5+ cifre). Hovedkode tæller fuldt, tillægskode halvt.
    Profilkoden er filteret: lotkoden skal BEGYNDE med profilkoden (efter normalisering).
    """
    best = 0.0
    for p in map(cpv_norm, profile_codes):
        if not p:
            continue
        w = {2: 1, 3: 2, 4: 3}.get(len(p), 4)
        if any(cpv_norm(c).startswith(p) for c in lot["cpv_main"]):
            best = max(best, w)
        if any(cpv_norm(c).startswith(p) for c in lot["cpv_add"]):
            best = max(best, w * 0.5)
    return best


def geo_match(profile_nuts, lot, buyers, allow_buyer_fallback=True):
    """
    Returnerer (matchet, grundlag). profile_nuts: præfikser som 'DK', 'DK04', 'DK042'.
    Grundlag: 'udfoerelsessted' | 'ordregiver' (fallback, vis 'sted ikke oplyst') | 'intet'.
    Kun danske steder (NUTS begynder med DK) kan matche en dansk profil.
    """
    places = lot["nuts"]
    basis = "udfoerelsessted"
    if not places and allow_buyer_fallback:
        places = [b.get("nuts") for b in buyers]
        if not places or not all(places):
            return False, "intet"
        basis = "ordregiver"
    if not places:
        return False, "intet"
    hit = lambda pl: bool(pl and pl.startswith("DK")) and any(pp and pp.startswith("DK") and pl.startswith(pp) for pp in profile_nuts)
    # Udførelsessted: ét match er nok. Ordregiver-fallback: ALLE ordregivere skal matche
    # (verificeret: udbud 00839451 har 70 EU-institutioner, hvoraf kun EEA ligger i København, DK011).
    ok = any(hit(p) for p in places) if basis == "udfoerelsessted" else all(hit(p) for p in places)
    return ok, basis


def is_current(notice, lot, now, superseded_ids=frozenset()):
    """Aktuelt udbud = udbudsbekendtgørelse (competition), ikke erstattet, og fristen ligger efter 'now'."""
    return (
        notice["notice_type_list"] == "competition"
        and notice["notice_id"] not in superseded_ids
        and lot["deadline_at"] is not None
        and lot["deadline_at"] > now
    )


def superseded_set(notices):
    return {n["supersedes_notice_id"] for n in notices if n["supersedes_notice_id"]}


def match_notice(profile, notice, now, superseded_ids=frozenset()):
    """
    profile = {'cpv': [...], 'nuts': [...]}. Returnerer None eller ét samlet match pr. notice,
    så et udbud med 54 delkontrakter giver ÉN linje i en mail.
    """
    hits = []
    for lot in notice["lots"]:
        if not is_current(notice, lot, now, superseded_ids):
            continue
        s = cpv_strength(profile["cpv"], lot)
        if s < 1:
            continue
        g, basis = geo_match(profile["nuts"], lot, notice["buyers"])
        if not g:
            continue
        hits.append((lot, s, basis))
    if not hits:
        return None
    return {
        "notice_id": notice["notice_id"],
        "publication_id": notice["publication_id"],
        "lots_matched": [h[0]["lot_id"] for h in hits],
        "lots_total": len(notice["lots"]),
        "score": max(h[1] for h in hits),
        "earliest_deadline": min(h[0]["deadline_at"] for h in hits),
        "geo_basis": "ordregiver" if all(h[2] == "ordregiver" for h in hits) else "udfoerelsessted",
    }
