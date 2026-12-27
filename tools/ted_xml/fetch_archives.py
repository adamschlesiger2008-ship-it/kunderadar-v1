"""Plan and optionally fetch official TED daily/monthly packs for a frozen audit.

Only public TED endpoints and local files are used. No database or credentials.
"""
import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import csv
from dataclasses import dataclass
from datetime import date, datetime
import json
from pathlib import Path
import re
import threading
from urllib.error import HTTPError
from urllib.request import urlopen
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

from collect_snapshot import extract_archive
import tarfile

BASE = "https://ted.europa.eu/packages"
COHORTS = ("active", "all", "buyer", "older", "olderBuyer")


@dataclass(frozen=True)
class Pack:
    name: str
    url: str
    expected: int


def release_dates(paths):
    result = {}
    seen_issues = set()
    for path in paths:
        with path.open(encoding="utf-8-sig", newline="") as stream:
            reader = csv.reader(stream)
            header = next(reader, [])
            if [value.strip() for value in header] != ["OJS", "Publication date"]:
                raise ValueError(f"Unexpected calendar header: {path}")
            for issue, value in reader:
                day = datetime.strptime(value.strip(), "%d/%m/%Y").date()
                if not issue.strip().isdigit() or not 1 <= int(issue) <= 366:
                    raise ValueError("Invalid OJS issue")
                code = f"{day.year}{int(issue):05d}"
                if day in result or code in seen_issues:
                    raise ValueError("Duplicate calendar release")
                result[day] = code
                seen_issues.add(code)
    return result


def snapshot_publications(snapshot):
    as_of = datetime.fromisoformat(snapshot["asOf"])
    if as_of.tzinfo is None:
        raise ValueError("Snapshot requires timezone")
    today = as_of.astimezone(ZoneInfo("Europe/Copenhagen")).date()
    wanted = {}
    cohort_ids = {}
    for cohort in COHORTS:
        group = snapshot["sets"][cohort]
        rows = group.get("rows")
        if rows is None or group.get("reported") != len(rows):
            raise ValueError(f"Incomplete cohort: {cohort}")
        seen = set()
        for row in rows:
            number = row["publication-number"]
            if not re.fullmatch(r"[0-9]{1,8}-[0-9]{4}", number):
                raise ValueError("Invalid publication number")
            key = number.lstrip("0")
            if key.startswith("-"):
                raise ValueError("Invalid publication number")
            day = date.fromisoformat(row["publication-date"][:10])
            if key in seen or day > today or (key in wanted and wanted[key] != day):
                raise ValueError(f"Inconsistent publication: {key}")
            seen.add(key)
            wanted[key] = day
        cohort_ids[cohort] = seen
    if not cohort_ids["active"] <= cohort_ids["all"]:
        raise ValueError("Active/ALL mismatch")
    return today, wanted


def plan_packs(snapshot, cache, releases, min_monthly=100, min_daily=5):
    today, wanted = snapshot_publications(snapshot)
    months = defaultdict(list)
    for key, day in wanted.items():
        if not (cache / f"{key}.xml").is_file():
            months[(day.year, day.month)].append(day)
    packs = []
    for (year, month), days in months.items():
        if (year, month) < (today.year, today.month) and len(days) >= min_monthly:
            packs.append(Pack(f"{year}-{month:02d}.tar.gz",
                              f"{BASE}/monthly/{year}-{month}", len(days)))
            continue
        for day in sorted(set(days)):
            count = days.count(day)
            if day in releases and count >= min_daily:
                code = releases[day]
                packs.append(Pack(f"{day.isoformat()}-{code}.tar.gz",
                                  f"{BASE}/daily/{code}", count))
    return sorted(packs, key=lambda pack: (-pack.expected, pack.name)), set(wanted)


def download_pack(pack, directory, byte_limit, halt):
    target = directory / pack.name
    if target.is_file():
        return target
    if halt.is_set():
        return None
    temporary = target.with_suffix(".part")
    try:
        with urlopen(pack.url, timeout=30) as response:
            address = urlsplit(response.geturl())
            if address.scheme != "https" or address.netloc != "ted.europa.eu":
                raise ValueError("Unexpected archive host")
            size = response.headers.get("Content-Length")
            if size and int(size) > byte_limit:
                raise ValueError("Archive exceeds byte limit")
            count = 0
            with temporary.open("wb") as stream:
                first = response.read(2)
                if first != b"\x1f\x8b":
                    raise ValueError("Archive is not gzip")
                count = len(first)
                if count > byte_limit:
                    raise ValueError("Archive exceeds byte limit")
                stream.write(first)
                while chunk := response.read(1024 * 1024):
                    count += len(chunk)
                    if count > byte_limit:
                        raise ValueError("Archive exceeds byte limit")
                    stream.write(chunk)
            if size and count != int(size):
                raise ValueError("Incomplete archive")
        temporary.replace(target)
        print(f"Downloaded {target.name}: {count} bytes", flush=True)
        return target
    except HTTPError as error:
        if error.code == 429:
            halt.set()  # No retry or queued request after a server rate limit.
        raise
    finally:
        temporary.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("--xml-cache", required=True, type=Path)
    parser.add_argument("--archives", required=True, type=Path)
    parser.add_argument("--calendar", action="append", default=[], type=Path)
    parser.add_argument("--min-monthly", type=int, default=100)
    parser.add_argument("--min-daily", type=int, default=5)
    parser.add_argument("--max-packs", type=int, default=10)
    parser.add_argument("--max-bytes", type=int, default=650_000_000)
    parser.add_argument("--execute", action="store_true")
    args = parser.parse_args()
    if min(args.min_monthly, args.min_daily, args.max_packs, args.max_bytes) < 1:
        parser.error("limits must be positive")
    snapshot = json.loads(args.snapshot.read_text())
    packs, wanted = plan_packs(snapshot, args.xml_cache, release_dates(args.calendar),
                              args.min_monthly, args.min_daily)
    selected = packs[:args.max_packs]
    for pack in selected:
        print(f"{pack.name}: {pack.expected} missing notices ({pack.url})", flush=True)
    print(f"Selected {len(selected)}/{len(packs)} packs; "
          f"{sum(pack.expected for pack in selected)} candidate notices", flush=True)
    if not args.execute:
        return
    args.archives.mkdir(parents=True, exist_ok=True)
    args.xml_cache.mkdir(parents=True, exist_ok=True)
    halt = threading.Event()
    errors = 0
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [(pack, pool.submit(download_pack, pack, args.archives,
                                      args.max_bytes, halt)) for pack in selected]
        # Single-threaded extraction prevents concurrent writes to the XML cache.
        for pack, future in futures:
            try:
                path = future.result()
                if path is None:
                    errors += 1
                    continue
                with tarfile.open(path, mode="r|gz") as archive:
                    found = extract_archive(archive, args.xml_cache, wanted)
                print(f"{path.name}: {found} new XML files", flush=True)
            except (OSError, ValueError, tarfile.TarError) as error:
                errors += 1
                print(f"{pack.name}: {error}", flush=True)
    cached = sum((args.xml_cache / f"{key}.xml").is_file() for key in wanted)
    print(f"Cached {cached}/{len(wanted)}; package errors: {errors}", flush=True)
    if errors:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
