"""Collect public TED search results and XML. Never connects to Supabase."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
import json
from pathlib import Path
import re
import tarfile
import threading
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

SEARCH = "https://api.ted.europa.eu/v3/notices/search"
FIELDS = ["notice-title", "publication-number", "publication-date", "form-type", "classification-cpv", "deadline", "deadline-receipt-request", "dps-usage-lot"]
MAX_BYTES = 16 * 1024 * 1024


class TedClient:
    def __init__(self):
        self.lock = threading.Lock()
        self.next_request = 0.0
        self.retry_after = 0.0
        self.halted = False
        self.requests = 0
        self.rate_limits = 0
        self.bytes = 0

    def request(self, url, payload=None):
        data = json.dumps(payload).encode() if payload is not None else None
        headers = {"Accept": "application/json" if data else "application/xml"}
        if data:
            headers["Content-Type"] = "application/json"
        for attempt in range(4):
            while True:
                with self.lock:
                    if self.halted:
                        raise ValueError("Retry-After exceeds this run's wait budget")
                    delay = max(self.next_request, self.retry_after) - time.monotonic()
                    if delay <= 0:
                        self.next_request = time.monotonic() + 0.9
                        self.requests += 1
                        break
                time.sleep(delay)
            try:
                with urlopen(Request(url, data=data, headers=headers), timeout=30) as response:
                    body = response.read(MAX_BYTES + 1)
                    if len(body) > MAX_BYTES:
                        raise ValueError("TED response exceeds size limit")
                    with self.lock:
                        self.bytes += len(body)
                    return body
            except HTTPError as error:
                if error.code == 429:
                    header = error.headers.get("Retry-After")
                    seconds = 0
                    if header:
                        try:
                            seconds = int(header)
                        except ValueError:
                            try:
                                seconds = (parsedate_to_datetime(header) - datetime.now(timezone.utc)).total_seconds()
                            except (TypeError, ValueError, OverflowError):
                                pass
                    with self.lock:
                        self.rate_limits += 1
                        if seconds > 300:
                            self.halted = True
                            raise ValueError("Retry-After exceeds this run's wait budget") from error
                        backoff_until = time.monotonic() + max(seconds, 30 * 2**attempt)
                        self.retry_after = max(self.retry_after, backoff_until)
                elif error.code not in {500, 502, 503, 504}:
                    raise
                else:
                    time.sleep(2**attempt)
            except (TimeoutError, URLError):
                if attempt == 3:
                    raise
                time.sleep(2**attempt)
        raise ValueError("TED retries exhausted")


def get_search(client, query, scope):
    started = time.monotonic()
    rows = {}
    duplicates = []
    total = None
    for page in range(1, 61):
        body = json.loads(client.request(SEARCH, {
            "query": query, "scope": scope, "limit": 250, "page": page,
            "fields": FIELDS, "paginationMode": "PAGE_NUMBER",
        }))
        count = body["totalNoticeCount"]
        if body.get("timedOut") or not isinstance(count, int) or (total is not None and total != count):
            raise ValueError("TED search timed out or its result count changed")
        total = count
        for row in body["notices"]:
            number = row["publication-number"]
            if not re.fullmatch(r"[0-9]{1,8}-[0-9]{4}", number):
                raise ValueError(f"Invalid publication number {number!r}")
            key = number.lstrip("0")
            if key in rows:
                duplicates.append(number)
            rows[key] = {field: row[field] for field in FIELDS if field in row}
        if len(rows) == total or not body["notices"]:
            break
    if len(rows) != total or duplicates:
        raise ValueError(f"Incomplete or duplicated result set: {len(rows)}/{total}, duplicates {duplicates}")
    return {"query": query, "scope": scope, "reported": total, "pages": page,
        "seconds": round(time.monotonic() - started, 2), "rows": list(rows.values())}


def collect_xml(client, directory, key):
    destination = directory / f"{key}.xml"
    if destination.exists():
        return key, None
    try:
        body = client.request(f"https://ted.europa.eu/en/notice/{key}/xml")
        if not re.search(rb"<(?:[\w.-]+:)?(?:ContractNotice|ContractAwardNotice|PriorInformationNotice|TED_EXPORT)\b", body[:4096]):
            raise ValueError("Response is not supported notice XML")
        temporary = destination.with_suffix(".xml.from-http")
        temporary.write_bytes(body)
        temporary.replace(destination)
        return key, None
    except (ValueError, HTTPError, URLError, TimeoutError) as error:
        return key, str(error)


def extract_archive(archive, directory, wanted, nested=True):
    """Read only matching files from official daily/monthly packs."""
    count = 0
    for member in archive:
        if not member.isfile():
            continue
        name = Path(member.name).name
        match = re.fullmatch(r"0*([0-9]{1,8})[_-]([0-9]{4})\.xml", name)
        if match:
            key = "-".join(match.groups())
            destination = directory / f"{key}.xml"
            if key in wanted and not destination.exists() and member.size <= MAX_BYTES:
                temporary = destination.with_suffix(".xml.from-archive")
                with archive.extractfile(member) as source:
                    temporary.write_bytes(source.read(MAX_BYTES + 1))
                temporary.replace(destination)
                count += 1
        elif nested and name.endswith(".tar.gz"):
            with archive.extractfile(member) as source:
                with tarfile.open(fileobj=source, mode="r|gz") as day:
                    count += extract_archive(day, directory, wanted, nested=False)
    return count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--as-of", help="UTC ISO time, defaults to now on first run")
    parser.add_argument("--search-only", action="store_true")
    parser.add_argument("--xml-cache", type=Path, help="shared publication XML cache across snapshots")
    parser.add_argument("--archives", type=Path, help="directory with TED daily/monthly .tar.gz files")
    parser.add_argument("--archives-only", action="store_true")
    parser.add_argument("--max-downloads", type=int, help="cap cache misses attempted in this run")
    parser.add_argument("--cohort", action="append", choices=("active", "all", "buyer", "older", "olderBuyer"), help="limit XML downloads to named cohort(s)")
    args = parser.parse_args()
    if args.max_downloads is not None and args.max_downloads < 1:
        parser.error("--max-downloads must be positive")
    args.directory.mkdir(parents=True, exist_ok=True)
    xml = args.xml_cache or args.directory / "xml"
    xml.mkdir(parents=True, exist_ok=True)
    manifest = args.directory / "search.json"
    client = TedClient()
    started = time.monotonic()
    if manifest.exists():
        snapshot = json.loads(manifest.read_text())
    else:
        now = datetime.fromisoformat(args.as_of) if args.as_of else datetime.now(timezone.utc)
        if now.tzinfo is None:
            parser.error("--as-of requires a timezone")
        now = now.astimezone(timezone.utc)
        window = (now - timedelta(days=90)).strftime("%Y%m%d")
        competition = "form-type = competition"
        place = "place-of-performance = DNK"
        base = f"{place} AND {competition} AND publication-date >= {window}"
        snapshot = {"asOf": now.isoformat(), "sets": {"active": get_search(client, base, "ACTIVE")}}
        for label, query, scope in (
            ("all", base, "ALL"),
            ("buyer", f"buyer-country = DNK AND NOT ({place}) AND {competition} AND publication-date >= {window}", "ACTIVE"),
            ("older", f"{place} AND {competition} AND publication-date < {window} AND deadline-receipt-request >= {now:%Y%m%d}", "ACTIVE"),
            ("olderBuyer", f"buyer-country = DNK AND NOT ({place}) AND {competition} AND publication-date < {window} AND deadline-receipt-request >= {now:%Y%m%d}", "ACTIVE"),
        ):
            try:
                snapshot["sets"][label] = get_search(client, query, scope)
            except (ValueError, HTTPError, URLError, TimeoutError) as error:
                print(f"{label}: {error}", flush=True)
                snapshot["sets"][label] = {"error": str(error), "query": query, "scope": scope}
        temporary = manifest.with_suffix(".tmp")
        temporary.write_text(json.dumps(snapshot, ensure_ascii=False))
        temporary.replace(manifest)
    for label, result in snapshot["sets"].items():
        print(f"{label}: {result.get('reported', result.get('error'))}", flush=True)
    if args.search_only:
        return
    active = {row["publication-number"].lstrip("0") for row in snapshot["sets"]["active"]["rows"]}
    ids = set(active)
    if args.cohort:
        ids = set()
    for label, result in snapshot["sets"].items():
        if args.cohort and label not in args.cohort:
            continue
        ids.update(row["publication-number"].lstrip("0") for row in result.get("rows", []))
    if args.archives:
        for path in sorted(args.archives.glob("*.tar.gz")):
            with tarfile.open(path, mode="r|gz") as archive:
                found = extract_archive(archive, xml, ids)
            print(f"{path.name}: {found} new XML files", flush=True)
    if args.archives_only:
        return
    def newest(number):
        sequence, year = number.split("-")
        return int(year), int(sequence)
    ordered = sorted(ids & active, key=newest, reverse=True) + sorted(ids - active, key=newest, reverse=True)
    missing = [key for key in ordered if not (xml / f"{key}.xml").is_file()]
    pending = missing[:args.max_downloads]
    errors = {}
    with ThreadPoolExecutor(max_workers=4) as executor:
        for index, (key, error) in enumerate(executor.map(lambda key: collect_xml(client, xml, key), pending), 1):
            if error:
                errors[key] = error
            if index % 50 == 0:
                print(f"XML {index}/{len(pending)}, errors: {len(errors)} (HTTP {client.requests}, 429 {client.rate_limits})", flush=True)
    metrics = {
        "expected": len(ids),
        "cachedAtStart": len(ids) - len(missing),
        "downloaded": len(ids) - len(missing) + len(pending) - len(errors),
        "deferred": len(missing) - len(pending),
        "errors": errors,
        "requestsThisRun": client.requests, "rateLimitsThisRun": client.rate_limits,
        "bytesThisRun": client.bytes, "secondsThisRun": round(time.monotonic() - started, 2),
    }
    target = args.directory / "collection.json"
    temporary = target.with_suffix(".tmp")
    temporary.write_text(json.dumps(metrics, ensure_ascii=False))
    temporary.replace(target)
    print({key: value for key, value in metrics.items() if key != "errors"}, flush=True)


if __name__ == "__main__":
    main()
