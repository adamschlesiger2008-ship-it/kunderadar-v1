import copy
from datetime import datetime, timezone
from pathlib import Path
import tempfile
import unittest
from build_review_feed import build, report_scope, NS, Excluded

NOW=datetime(2026,12,27,12,tzinfo=timezone.utc)
ID="123456-2026"
XML=f"""<ContractNotice xmlns="{NS['cn']}" xmlns:cac="{NS['cac']}" xmlns:cbc="{NS['cbc']}" xmlns:ext="{NS['ext']}" xmlns:efext="{NS['efext']}" xmlns:efac="{NS['efac']}" xmlns:efbc="{NS['efbc']}">
<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent><efext:EformsExtension><efac:Publication><efbc:NoticePublicationID>{ID}</efbc:NoticePublicationID><efbc:PublicationDate>2026-12-20+01:00</efbc:PublicationDate></efac:Publication><efac:Organizations><efac:Organization><efac:Company><cac:PartyIdentification><cbc:ID>ORG-0001</cbc:ID></cac:PartyIdentification><cac:PartyName><cbc:Name>Testkommune</cbc:Name></cac:PartyName></efac:Company></efac:Organization></efac:Organizations></efext:EformsExtension></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>
<cbc:NoticeTypeCode listName="competition">cn-standard</cbc:NoticeTypeCode><cac:ContractingParty><cac:Party><cac:PartyIdentification><cbc:ID>ORG-0001</cbc:ID></cac:PartyIdentification></cac:Party></cac:ContractingParty>
<cac:ProcurementProjectLot><cbc:ID>LOT-0001</cbc:ID><cac:ProcurementProject><cbc:Name languageID="DAN">Testopgave</cbc:Name><cbc:Description languageID="DAN">Testbeskrivelse</cbc:Description><cac:MainCommodityClassification><cbc:ItemClassificationCode>45000000</cbc:ItemClassificationCode></cac:MainCommodityClassification><cac:RealizedLocation><cac:Address><cbc:CountrySubentityCode>DK041</cbc:CountrySubentityCode><cac:Country><cbc:IdentificationCode>DNK</cbc:IdentificationCode></cac:Country></cac:Address></cac:RealizedLocation></cac:ProcurementProject>
<cac:TenderingProcess><cac:TenderSubmissionDeadlinePeriod><cbc:EndDate>2026-12-30+01:00</cbc:EndDate><cbc:EndTime>12:00:00+01:00</cbc:EndTime></cac:TenderSubmissionDeadlinePeriod></cac:TenderingProcess></cac:ProcurementProjectLot></ContractNotice>"""


class ReviewFeedTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.directory=Path(self.tmp.name);self.path=self.directory/(ID+".xml");self.path.write_text(XML)
        self.candidate={"id":ID,"cohorts":["active","all"],"lots":[{"id":"LOT-0001","deadlines":{"tender":"2026-12-30T11:00:00Z"},"basis":"performance","conflict":False,"places":[{"countries":["DNK"],"nuts":["DK041"]}],"mainCpv":["45000000"],"dps":False}]}
        self.report={"asOf":"2026-12-27T11:00:00Z","coverage":{"unresolvedXml":[],"incompleteCohorts":[],"legacyManualReview":[]},"eformsReview":{"readyForManualReview":True,"productionReady":False,"candidateIds":[ID]},"writePlan":{"validUntil":"2026-12-28T13:00:00Z","visibility":[]},"duplicates":[],"candidates":[self.candidate],"geographyReview":[],"suppressed":[]}
        self.rows=[{"publication_number":ID,"review_status":"pending","source_url":"https://ted.europa.eu/da/notice/-/detail/"+ID,"publication_date":"2026-12-20","deadlines":["2026-12-30T11:00:00Z"],"cpv_codes":["45000000"]}]
    def run_build(self): return build(self.report,self.rows,self.directory,NOW)
    def test_exact_xml_feed(self):
        out=self.run_build(); self.assertEqual(out["stats"]["passed"],1)
        item=out["items"][0];self.assertEqual(item["deadlineAt"],"2026-12-30T11:00:00Z")
        self.assertEqual(item["region"],"Midtjylland");self.assertEqual(item["issuer"],"Testkommune");self.assertEqual(item["reviewStatus"],"pending")
        self.assertEqual(out["mode"],"internal-review")
    def test_wrong_db_deadline_and_status_held(self):
        self.rows[0]["deadlines"]=["2026-12-30T10:00:00Z"]
        self.assertEqual(self.run_build()["stats"]["heldReasons"],{"staging_deadline_mismatch":1})
        self.rows[0]["review_status"]="verified"
        self.assertEqual(self.run_build()["stats"]["passed"],0)
    def test_ambiguous_time_and_unknown_region_held(self):
        self.path.write_text(XML.replace("12:00:00+01:00","12:00:00+02:00"))
        self.assertEqual(self.run_build()["stats"]["heldReasons"],{"ambiguous_deadline_offset":1})
        self.path.write_text(XML.replace(">DNK<",">NOR<"))
        self.assertEqual(self.run_build()["stats"]["heldReasons"],{"non_dk_or_unknown_region":1})
    def test_legacy_and_incomplete_extract_fail(self):
        self.report["coverage"]["legacyManualReview"]=[{"id":ID}]
        with self.assertRaisesRegex(Excluded,"incomplete_database_extract"):self.run_build()
        self.report["coverage"]["legacyManualReview"]=[];self.rows=[]
        with self.assertRaisesRegex(Excluded,"incomplete_database_extract"):self.run_build()
    def test_expired_or_public_snapshot_fails(self):
        self.report["writePlan"]["validUntil"]="2026-12-27T11:59:00Z"
        with self.assertRaisesRegex(Excluded,"expired_snapshot"):self.run_build()
        self.report["writePlan"]["validUntil"]="2026-12-28T13:00:00Z";self.report["writePlan"]["visibility"]=[ID]
        with self.assertRaisesRegex(Excluded,"incomplete_or_public_plan"):self.run_build()
    def test_report_scope_holds_participation_dps_and_multiregion(self):
        for field,value in [("deadlines",{"participation":"2026-12-30T11:00:00Z"}),("dps",True),("places",[{"countries":["DNK"],"nuts":["DK041","DK031"]}])]:
            c=copy.deepcopy(self.candidate);c["lots"][0][field]=value;self.assertFalse(report_scope(c))
    def test_doctype_is_held(self):
        self.path.write_text("<!DOCTYPE ContractNotice>"+XML)
        self.assertEqual(self.run_build()["stats"]["heldReasons"],{"unsafe_xml":1})

if __name__=="__main__":unittest.main()
