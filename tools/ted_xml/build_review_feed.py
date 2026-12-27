"""Generate an internal, expiring dashboard preview, not a release feed.
Requires the frozen XML report, XML cache and a read-only database extract.
No imports, publication, database client or network access.
"""
import argparse
from collections import Counter
from datetime import datetime, timezone
import json
from pathlib import Path
import re
from xml.etree import ElementTree as ET
from zoneinfo import ZoneInfo

NS = {
    "cn": "urn:oasis:names:specification:ubl:schema:xsd:ContractNotice-2",
    "cac": "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2",
    "cbc": "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",
    "ext": "urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2",
    "efext": "http://data.europa.eu/p27/eforms-ubl-extensions/1",
    "efac": "http://data.europa.eu/p27/eforms-ubl-extension-aggregate-components/1",
    "efbc": "http://data.europa.eu/p27/eforms-ubl-extension-basic-components/1",
}
REGIONS = {"DK01":"Hovedstaden","DK02":"Sjælland","DK03":"Syddanmark","DK04":"Midtjylland","DK05":"Nordjylland"}
DK = ZoneInfo("Europe/Copenhagen")
CATEGORIES = {"45":"Byggeri og anlæg","72":"IT","48":"Software","33":"Sundhed og medicin","85":"Sundhedsydelser","50":"Reparation og vedligehold","60":"Transport og logistik","63":"Transport og logistik","90":"Miljø og rengøring","79":"Erhvervsservice og rådgivning","71":"Teknisk rådgivning","34":"Køretøjer og transportudstyr","44":"Byggematerialer","31":"Elektrisk udstyr","42":"Industrimaskiner","55":"Mad og catering","77":"Landbrug og grøn pleje"}


class Excluded(ValueError):
    pass


def need(test, reason):
    if not test:
        raise Excluded(reason)


def instant(value):
    dt = datetime.fromisoformat(value)
    need(dt.tzinfo is not None, "missing_timezone")
    return dt.astimezone(timezone.utc)


def key(value):
    need(isinstance(value,str) and re.fullmatch(r"[0-9]{1,8}-[0-9]{4}", value), "bad_publication")
    return value.lstrip("0")


def report_scope(candidate):
    if candidate.get("cohorts") != ["active","all"] or len(candidate.get("lots",[])) != 1:
        return False
    lot = candidate["lots"][0]
    places = lot.get("places",[])
    return bool(lot.get("deadlines",{}).get("tender") and not lot.get("dps")
        and lot.get("basis") == "performance" and not lot.get("conflict") and places
        and all(p.get("countries")==["DNK"] and p.get("nuts") and
                all(re.fullmatch(r"DK0[1-5][0-9]",n) for n in p["nuts"]) for p in places)
        and len({n[:4] for p in places for n in p["nuts"]}) == 1
        and len(lot.get("mainCpv",[])) == 1)


def one_text(el, path):
    nodes = el.findall(path, NS)
    need(len(nodes)==1 and (nodes[0].text or "").strip(), "missing_or_ambiguous_xml_field")
    return nodes[0].text.strip()


def danish_text(el, path):
    vals = [n.text.strip() for n in el.findall(path,NS)
            if n.get("languageID") in ("DAN","dan","da") and n.text and n.text.strip()]
    need(len(set(vals))==1, "missing_or_ambiguous_danish_text")
    return vals[0]


def check_notice(candidate, db, xml_path, now):
    ident = key(candidate["id"])
    lot_report = candidate["lots"][0]
    need(key(db["publication_number"])==ident and db["review_status"]=="pending","not_pending_or_identity")
    url="https://ted.europa.eu/da/notice/-/detail/"+ident
    need(db["source_url"]==url,"source_mismatch")
    raw=xml_path.read_bytes()
    need(len(raw)<16*1024*1024 and b"<!DOCTYPE" not in raw.upper(),"unsafe_xml")
    root=ET.fromstring(raw)
    need(root.tag=="{"+NS["cn"]+"}ContractNotice","not_contract_notice")
    kind=root.find("cbc:NoticeTypeCode",NS)
    need(kind is not None and kind.get("listName")=="competition","not_competition")
    ext=root.find("ext:UBLExtensions/ext:UBLExtension/ext:ExtensionContent/efext:EformsExtension",NS)
    need(ext is not None,"missing_extension")
    need(key(one_text(ext,"efac:Publication/efbc:NoticePublicationID"))==ident,"xml_identity")
    published=one_text(ext,"efac:Publication/efbc:PublicationDate")[:10]
    need(published==db["publication_date"],"publication_date_mismatch")
    lots=root.findall("cac:ProcurementProjectLot",NS)
    need(len(lots)==1,"multiple_xml_lots")
    lot=lots[0]
    lot_id=one_text(lot,"cbc:ID")
    need(lot_id==lot_report["id"],"lot_identity_mismatch")
    project=lot.find("cac:ProcurementProject",NS)
    need(project is not None,"missing_project")
    process=lot.find("cac:TenderingProcess",NS)
    need(process is not None,"missing_process")
    need(not process.findall("cac:ParticipationRequestReceptionPeriod",NS),"separate_participation_deadline")
    need(not any(n.get("listName")=="dps-usage" and (n.text or "").strip() in ("dps-list","dps-nlist")
                 for n in process.findall("cac:ContractingSystem/cbc:ContractingSystemTypeCode",NS)),"dps")
    periods=process.findall("cac:TenderSubmissionDeadlinePeriod",NS)
    need(len(periods)==1,"ambiguous_tender_period")
    date=one_text(periods[0],"cbc:EndDate")
    time=one_text(periods[0],"cbc:EndTime")
    dm=re.fullmatch(r"(\d{4}-\d{2}-\d{2})(Z|[+-]\d{2}:\d{2})?",date)
    tm=re.fullmatch(r"(\d{2}:\d{2}:\d{2}(?:\.\d+)?)(Z|[+-]\d{2}:\d{2})?",time)
    need(dm and tm and (tm[2] or dm[2]) and (not tm[2] or not dm[2] or tm[2]==dm[2]),"ambiguous_deadline_offset")
    deadline=instant(dm[1]+"T"+tm[1]+(tm[2] or dm[2]))
    need(deadline>now and deadline==instant(lot_report["deadlines"]["tender"]),"deadline_xml_mismatch_or_expired")
    need({instant(d) for d in db["deadlines"]}=={deadline},"staging_deadline_mismatch")
    places=project.findall("cac:RealizedLocation/cac:Address",NS)
    need(places,"no_lot_performance_address")
    nuts=set()
    for location in places:
        country=one_text(location,"cac:Country/cbc:IdentificationCode")
        nut=one_text(location,"cbc:CountrySubentityCode")
        need(country=="DNK" and re.fullmatch(r"DK0[1-5][0-9]",nut),"non_dk_or_unknown_region")
        nuts.add(nut)
    need(nuts=={n for p in lot_report["places"] for n in p["nuts"]} and len({n[:4] for n in nuts})==1,"region_mismatch")
    cpv=one_text(project,"cac:MainCommodityClassification/cbc:ItemClassificationCode").split("-")[0]
    need(re.fullmatch(r"\d{8}",cpv) and lot_report["mainCpv"]==[cpv] and cpv in db["cpv_codes"],"cpv_mismatch")
    buyer_ids=[one_text(b,"cac:Party/cac:PartyIdentification/cbc:ID") for b in root.findall("cac:ContractingParty",NS)]
    need(len(buyer_ids)==1,"multiple_or_missing_buyers")
    buyer_companies=[c for c in ext.findall("efac:Organizations/efac:Organization/efac:Company",NS)
        if c.findtext("cac:PartyIdentification/cbc:ID",namespaces=NS)==buyer_ids[0]]
    need(len(buyer_companies)==1,"buyer_identity_mismatch")
    issuer=one_text(buyer_companies[0],"cac:PartyName/cbc:Name")
    title=danish_text(project,"cbc:Name")
    description=danish_text(project,"cbc:Description")
    need(len(title)<=500 and len(issuer)<=500 and len(description)<=25000,"oversized_text")
    region=REGIONS[next(iter(nuts))[:4]]
    return {"id":"ted-"+ident,"publicationNumber":ident,"lotId":lot_id,"title":title,"description":description,
            "category":CATEGORIES.get(cpv[:2],"CPV "+cpv[:2]),"region":region,"city":"Opgavested ikke nærmere angivet",
            "issuer":issuer,"publishedAt":published,"deadline":deadline.astimezone(DK).date().isoformat(),
            "deadlineAt":deadline.isoformat().replace("+00:00","Z"),"sourceName":"TED","sourceUrl":url,
            "isDemo":False,"reviewStatus":"pending","mainCpv":cpv,"nuts":sorted(nuts)}


def build(report, rows, cache, now):
    coverage=report["coverage"]; review=report["eformsReview"]; plan=report["writePlan"]
    expires=instant(plan["validUntil"]); as_of=instant(report["asOf"])
    need(as_of<=now<expires and (expires-as_of).total_seconds()<=26*3600,"expired_snapshot")
    need(review["readyForManualReview"] is True and review["productionReady"] is False
         and not coverage["unresolvedXml"] and not coverage["incompleteCohorts"] and not report["duplicates"]
         and plan["visibility"]==[],"incomplete_or_public_plan")
    excluded_ids={key(c["id"]) for c in coverage["legacyManualReview"]}|{key(c["id"]) for c in report["geographyReview"]}|{key(i) for i in report["suppressed"]}
    allowed={key(i) for i in review["candidateIds"]}
    candidates=[c for c in report["candidates"] if report_scope(c) and key(c["id"]) in allowed and key(c["id"]) not in excluded_ids]
    db={key(r["publication_number"]):r for r in rows}
    need(len(db)==len(rows),"duplicate_db_ids")
    need({key(c["id"]) for c in candidates}==set(db),"incomplete_database_extract")
    accepted=[]; reasons=Counter()
    for c in candidates:
        ident=key(c["id"])
        try:
            accepted.append(check_notice(c,db[ident],cache/(ident+".xml"),now))
        except (Excluded,ValueError,ET.ParseError,OSError) as exc:
            reasons[str(exc) if isinstance(exc,Excluded) else "unreadable_or_invalid_xml"]+=1
    accepted.sort(key=lambda r:(r["deadlineAt"],r["id"]))
    need(len({r["id"] for r in accepted})==len(accepted),"duplicate_feed_ids")
    return {"mode":"internal-review","asOf":report["asOf"],"validUntil":plan["validUntil"],
            "reviewStatus":"pending","items":accepted,"stats":{"reportCandidates":len(report["candidates"]),
                "strictScope":len(candidates),"passed":len(accepted),"held":len(candidates)-len(accepted),"heldReasons":dict(reasons)}}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report",type=Path);parser.add_argument("database",type=Path)
    parser.add_argument("xml_cache",type=Path);parser.add_argument("output",type=Path)
    args=parser.parse_args()
    result=build(json.loads(args.report.read_text()),json.loads(args.database.read_text()),args.xml_cache,datetime.now(timezone.utc))
    with args.output.open("x",encoding="utf-8") as f:
        args.output.chmod(0o600);json.dump(result,f,ensure_ascii=False)
    print(json.dumps(result["stats"],ensure_ascii=False))


if __name__=="__main__":
    main()
