"""Regression checks against reduced copies of nine public TED notices."""
import datetime as dt
import gzip
from pathlib import Path
import unittest
from zoneinfo import ZoneInfo

from kunderadar_ted import cpv_norm, match_notice, parse_notice

FIXTURES = Path(__file__).with_name("fixtures")
CPH = ZoneInfo("Europe/Copenhagen")
NOW = dt.datetime(2026, 12, 3, 20, 0, tzinfo=CPH)

def dtc(s): return dt.datetime.fromisoformat(s).astimezone(CPH)


class TedXmlTests(unittest.TestCase):
    def test_public_notices(self):
        notices = [parse_notice(gzip.decompress(path.read_bytes())) for path in sorted(FIXTURES.glob("*.xml.gz"))]
        N = {n["publication_id"].split("-")[0]: n for n in notices}
        # T1 antal lots
        assert {k: len(v["lots"]) for k, v in N.items()} == {"00842268": 54, "00839785": 1, "00842034": 0, "00842586": 19, "00839451": 2, "00839910": 1, "00841504": 1, "00841648": 3, "00840633": 8}
        # T2 tidszone: 08:00 UTC = 09:00 dansk tid
        assert N["00839785"]["lots"][0]["deadline_at"] == dtc("2027-01-11T09:00:00+01:00")
        # T3 rettelser
        assert N["00841504"]["supersedes_notice_id"] == "99709ef6-6b5f-49f5-bc8a-76deb333098c"
        assert N["00842586"]["supersedes_notice_id"] == "cea12a61-952c-43f7-89fc-c5d4b9dd6d43"
        assert N["00839451"]["supersedes_notice_id"] == "2e02c6e7-6560-4f8b-acf8-5edcb4dad899"
        assert sum(1 for n in N.values() if n["supersedes_notice_id"]) == 3
        assert all(n["version_id"] == "01" for n in N.values())     # VersionID kan IKKE bruges til rækkefølge
        # T4/T5 branche
        P_waste = {"cpv": ["9051"], "nuts": ["DK01"]}
        assert match_notice(P_waste, N["00841648"], NOW)["lots_matched"] == ["LOT-0001", "LOT-0002", "LOT-0003"]
        assert all(match_notice(P_waste, n, NOW) is None for k, n in N.items() if k != "00841648")
        assert all(match_notice({"cpv": ["45"], "nuts": ["DK"]}, n, NOW) is None for n in N.values())
        # T6 software + Hovedstaden
        m = match_notice({"cpv": ["72"], "nuts": ["DK01"]}, N["00839785"], NOW)
        assert m and m["score"] == 1 and m["geo_basis"] == "udfoerelsessted"
        assert match_notice({"cpv": ["72"], "nuts": ["DK"]}, N["00839910"], NOW) is None   # tildelingsbekendtgørelse er ikke aktuel
        # T7 geografi
        assert match_notice({"cpv": ["38"], "nuts": ["DK04"]}, N["00841504"], NOW)
        assert match_notice({"cpv": ["38"], "nuts": ["DK03"]}, N["00841504"], NOW) is None
        assert match_notice({"cpv": ["33141"], "nuts": ["DK03"]}, N["00842268"], NOW)
        # T8 EU-institution uden dansk sted
        assert match_notice({"cpv": ["66"], "nuts": ["DK"]}, N["00839451"], NOW) is None
        assert N["00839451"]["lots"][0]["nuts"] == [] and N["00839451"]["buyers"][0]["nuts"] == "LU000"
        # T9 aggregering: 54 delkontrakter giver ét match
        m = match_notice({"cpv": ["33141"], "nuts": ["DK04"]}, N["00842268"], NOW)
        assert len(m["lots_matched"]) == 54 and m["lots_total"] == 54 and m["earliest_deadline"] == dtc("2027-01-27T12:00:00+01:00")
        # T10 frist passeret
        n = N["00842586"]
        assert match_notice({"cpv": ["33140"], "nuts": ["DK"]}, n, dtc("2026-12-08T11:30:00+01:00"))
        assert match_notice({"cpv": ["33140"], "nuts": ["DK"]}, n, dtc("2026-12-08T12:30:00+01:00")) is None
        # T11/T12 forhåndsmeddelelse og tildeling
        assert N["00842034"]["notice_type"] == "pin-buyer" and N["00842034"]["procedure_id"] is None and N["00842034"]["lots"] == []
        assert N["00839910"]["notice_type"] == "can-standard" and N["00839910"]["lots"][0]["deadline_at"] is None
        # T13 (syntetisk) erstattet notice udelukkes
        assert match_notice({"cpv": ["72"], "nuts": ["DK"]}, N["00839785"], NOW, {"f81fb4f7-e817-4879-8855-20a686ecd211"}) is None
        # T14 ordregivernavn kan være rådgiver
        assert N["00841648"]["buyers"][0]["name"] == "K. Thomsen Udbudsrådgivning"
        # T15 værdi
        v = N["00842586"]
        assert v["project"]["value"] == 105926850.0 and round(sum(l["value"] for l in v["lots"])) == 110329580   # projekt ≠ sum af lots
        assert N["00841648"]["lots"][0]["value"] is None and N["00841648"]["project"]["value"] == 1474000.0
        assert N["00842268"]["lots"][0]["value"] is None and N["00842268"]["project"]["value"] is None
        # T16 CPV-normalisering
        assert cpv_norm("90512000") == "90512" and cpv_norm("33000000") == "33" and cpv_norm("33141000-6") == "33141"
        # T17 hver lot har samme frist inden for en notice (i stikprøven)
        for k, n in N.items():
            assert len({l["deadline_at"] for l in n["lots"]}) <= 1, k
