from datetime import datetime, timezone
import copy
import unittest

from prepare_staging_transaction import envelope, rehearsal_sql

NOW = datetime(2026, 12, 27, 12, tzinfo=timezone.utc)
HASH = "a" * 32
AS_OF = NOW.isoformat()


def report():
    return {
        "asOf": AS_OF,
        "coverage": {"expected": 2, "parsed": 1, "missing": [{"id": "99-2020"}],
                     "legacyManualReview": [{"id": "99-2020"}], "unresolvedXml": [],
                     "incompleteCohorts": []},
        "duplicates": [], "candidates": [{"id": "123-2026"}], "suppressed": [],
        "eformsReview": {"readyForManualReview": True, "productionReady": False, "blockers": [],
                         "candidateIds": ["123-2026"]},
        "writePlan": {
            "applied": False, "validUntil": "2026-12-28T12:00:00Z",
            "releaseReady": False, "blockers": ["unavailable or invalid XML"], "visibility": [],
            "operations": [{"kind": "insert", "row": {
                "publication_number": "123-2026", "title": "$kr_body$ $kr_plan$",
                "publication_date": "2026-12-27", "cpv_codes": ["45000000"],
                "deadlines": ["2027-01-03T11:00:00Z"],
                "source_url": "https://ted.europa.eu/da/notice/-/detail/123-2026",
                "raw_notice": {"publication-number": "000123-2026"},
                "last_seen_at": AS_OF, "review_status": "pending",
            }}],
        },
    }


class RehearsalCompilerTests(unittest.TestCase):
    def compile(self, source):
        return envelope(source, 1, HASH, now=NOW)

    def test_only_rollback_and_delimiter_collision_handled(self):
        manifest = self.compile(report())
        sql = rehearsal_sql(manifest)
        self.assertIn("LOCK TABLE public.kr_ted_notices IN SHARE ROW EXCLUSIVE MODE", sql)
        self.assertIn("DO $kr_body_$", sql)
        self.assertIn("$kr_plan_$", sql)
        self.assertTrue(sql.endswith("ROLLBACK;\n"))
        self.assertNotIn("\nCOMMIT;", sql)

    def test_unresolved_or_public_plan_rejected(self):
        for mutate in [
            lambda r: r["coverage"]["unresolvedXml"].append({"id": "5-2026"}),
            lambda r: r["coverage"]["incompleteCohorts"].append("all"),
            lambda r: r["writePlan"]["visibility"].append({"id": "123-2026"}),
            lambda r: r["writePlan"].update(blockers=["unknown"]),
            lambda r: r["eformsReview"].update(productionReady=True),
        ]:
            with self.subTest(mutate=mutate):
                r = report()
                mutate(r)
                with self.assertRaises(ValueError):
                    self.compile(r)

    def test_stale_report_and_invalid_fingerprint_rejected(self):
        r = report()
        r["writePlan"]["validUntil"] = "2026-12-27T11:59:00Z"
        with self.assertRaisesRegex(ValueError, "Stale"):
            self.compile(r)
        with self.assertRaisesRegex(ValueError, "fingerprint"):
            envelope(report(), 1, "wrong", now=NOW)

    def test_duplicate_legacy_and_publish_attempt_rejected(self):
        r = report()
        r["writePlan"]["operations"].append(copy.deepcopy(r["writePlan"]["operations"][0]))
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            self.compile(r)
        r = report()
        r["eformsReview"]["candidateIds"].append("99-2020")
        r["candidates"].append({"id": "99-2020"})
        with self.assertRaisesRegex(ValueError, "Legacy"):
            self.compile(r)
        r = report()
        r["writePlan"]["operations"][0]["row"]["review_status"] = "verified"
        with self.assertRaisesRegex(ValueError, "pending"):
            self.compile(r)

    def test_wrong_raw_identity_and_expired_deadline_rejected(self):
        r = report()
        r["writePlan"]["operations"][0]["row"]["raw_notice"]["publication-number"] = "124-2026"
        with self.assertRaisesRegex(ValueError, "raw notice identity"):
            self.compile(r)
        r = report()
        r["writePlan"]["operations"][0]["row"]["deadlines"] = ["2026-12-27T11:00:00Z"]
        with self.assertRaisesRegex(ValueError, "Non-future"):
            self.compile(r)


if __name__ == "__main__":
    unittest.main()
