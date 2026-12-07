"""Regression tests for the resumable, bounded TED collector."""
from contextlib import redirect_stdout
from io import StringIO
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

import collect_snapshot
from check_staging_plan import validation_query


class SnapshotTests(unittest.TestCase):
    def test_resume_reuses_cache_and_keeps_frozen_search(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            snapshot = directory / "checkpoint"
            snapshot.mkdir()
            cache = directory / "xml-cache"
            fixture = json.dumps({
                "asOf": "2026-12-07T18:31:00Z",
                "sets": {"active": {"reported": 2, "rows": [
                    {"publication-number": "839785-2026"},
                    {"publication-number": "842268-2026"},
                ]}},
            })
            (snapshot / "search.json").write_text(fixture)
            accessed = []

            def collect(_client, destination, key):
                accessed.append(key)
                (destination / f"{key}.xml").write_text("<cached/>")
                return key, None

            args = ["collect_snapshot.py", str(snapshot), "--xml-cache", str(cache), "--max-downloads", "1"]
            with patch("sys.argv", args), patch.object(collect_snapshot, "collect_xml", collect):
                with redirect_stdout(StringIO()):
                    collect_snapshot.main()
                    collect_snapshot.main()
            self.assertEqual(accessed, ["842268-2026", "839785-2026"])
            self.assertEqual(fixture, (snapshot / "search.json").read_text())
            metrics = json.loads((snapshot / "collection.json").read_text())
            self.assertEqual((metrics["cachedAtStart"], metrics["deferred"]), (1, 0))

    def test_excessive_retry_after_halts_other_requests(self):
        client = collect_snapshot.TedClient()
        error = HTTPError(collect_snapshot.SEARCH, 429, "Rate limited", {"Retry-After": "301"}, None)
        with patch.object(collect_snapshot, "urlopen", side_effect=error) as request:
            with self.assertRaisesRegex(ValueError, "wait budget"):
                client.request(collect_snapshot.SEARCH)
            with self.assertRaisesRegex(ValueError, "wait budget"):
                client.request(collect_snapshot.SEARCH)
        self.assertEqual(request.call_count, 1)
        self.assertEqual(client.rate_limits, 1)

    def test_sql_generator_preserves_text_as_data(self):
        query = validation_query([{
            "kind": "insert",
            "row": {
                "publication_number": "123-2026",
                "title": "Title's $ted_plan$ quote",
                "raw_notice": {"discarded": "private baseline fields are never needed in SQL"},
            },
        }])
        self.assertIn("$ted_planx$[", query)
        self.assertIn("Title's $ted_plan$ quote", query)
        self.assertNotIn("discarded", query)
        self.assertTrue(query.startswith("with operations as"))
