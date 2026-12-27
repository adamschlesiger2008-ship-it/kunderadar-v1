from datetime import date
import gzip
from io import BytesIO
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from fetch_archives import Pack, download_pack, plan_packs, release_dates


def snapshot(rows):
    empty = {"rows": [], "reported": 0}
    populated = {"rows": rows, "reported": len(rows)}
    return {"asOf": "2026-12-27T11:00:00Z", "sets": {
        "active": populated, "all": populated, "buyer": empty,
        "older": empty, "olderBuyer": empty,
    }}


def row(key, day):
    return {"publication-number": key, "publication-date": day}


class Response(BytesIO):
    def __init__(self, value, url="https://ted.europa.eu/packages/daily/202600233"):
        super().__init__(value)
        self.headers = {"Content-Length": str(len(value))}
        self.url = url

    def geturl(self):
        return self.url


class ArchiveTests(unittest.TestCase):
    def test_plan_completed_month_and_current_daily_without_duplicates(self):
        records = [row("000001-2026", "2026-11-03+01:00"),
                   row("2-2026", "2026-11-03+01:00"),
                   row("3-2026", "2026-12-01+01:00"),
                   row("4-2026", "2026-12-01+01:00"),
                   row("5-2026", "2026-12-02+01:00")]
        with tempfile.TemporaryDirectory() as directory:
            cache = Path(directory)
            (cache / "5-2026.xml").touch()
            packs, wanted = plan_packs(snapshot(records), cache,
                                      {date(2026, 12, 1): "202600233"},
                                      min_monthly=2, min_daily=2)
            self.assertEqual(len(wanted), 5)
            self.assertEqual([(p.url, p.expected) for p in packs], [
                ("https://ted.europa.eu/packages/monthly/2026-11", 2),
                ("https://ted.europa.eu/packages/daily/202600233", 2),
            ])

    def test_no_guessing_daily_issue_or_incomplete_cohorts(self):
        with tempfile.TemporaryDirectory() as directory:
            cache = Path(directory)
            source = snapshot([row("1-2026", "2026-12-01")])
            self.assertEqual(plan_packs(source, cache, {}, 1, 1)[0], [])
            source["sets"]["all"] = {"rows": [], "reported": 0}
            with self.assertRaisesRegex(ValueError, "Active/ALL mismatch"):
                plan_packs(source, cache, {}, 1, 1)

    def test_calendar_rejects_duplicate_release(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "calendar.csv"
            path.write_text("OJS,Publication date \n233,01/12/2026  \n")
            self.assertEqual(release_dates([path]),
                             {date(2026, 12, 1): "202600233"})
            path.write_text("OJS,Publication date\n233,01/12/2026\n233,02/12/2026\n")
            with self.assertRaisesRegex(ValueError, "Duplicate"):
                release_dates([path])

    def test_download_atomic_reuse_and_limit(self):
        pack = Pack("day.tar.gz", "https://ted.europa.eu/packages/daily/202600233", 5)
        body = gzip.compress(b"public data")
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            with patch("fetch_archives.urlopen", side_effect=lambda *a, **kw: Response(body)) as request:
                with self.assertRaisesRegex(ValueError, "byte limit"):
                    download_pack(pack, folder, len(body) - 1, threading.Event())
                self.assertEqual(list(folder.iterdir()), [])
                target = download_pack(pack, folder, len(body), threading.Event())
                self.assertEqual(target.read_bytes(), body)
                self.assertEqual(download_pack(pack, folder, len(body), threading.Event()), target)
                self.assertEqual(request.call_count, 2)

    def test_rejects_non_ted_redirect_and_truncated_body(self):
        pack = Pack("day.tar.gz", "https://ted.europa.eu/packages/daily/202600233", 5)
        body = gzip.compress(b"public data")
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            with patch("fetch_archives.urlopen", return_value=Response(body, "https://example.com/archive")):
                with self.assertRaisesRegex(ValueError, "Unexpected archive host"):
                    download_pack(pack, folder, 100, threading.Event())
            response = Response(body)
            response.headers["Content-Length"] = str(len(body) + 1)
            with patch("fetch_archives.urlopen", return_value=response):
                with self.assertRaisesRegex(ValueError, "Incomplete archive"):
                    download_pack(pack, folder, 100, threading.Event())
            self.assertEqual(list(folder.iterdir()), [])

    def test_rate_limit_stops_following_download(self):
        pack = Pack("day.tar.gz", "https://ted.europa.eu/packages/daily/202600233", 5)
        halt = threading.Event()
        with tempfile.TemporaryDirectory() as directory:
            with patch("fetch_archives.urlopen", side_effect=HTTPError(pack.url, 429, "Rate limit", {}, None)) as request:
                with self.assertRaises(HTTPError):
                    download_pack(pack, Path(directory), 100, halt)
                self.assertTrue(halt.is_set())
                self.assertIsNone(download_pack(pack, Path(directory), 100, halt))
                self.assertEqual(request.call_count, 1)


if __name__ == "__main__":
    unittest.main()
