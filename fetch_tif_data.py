"""
TIF Scorecard - statewide data fetcher.

Pulls three Wisconsin DOR sources and merges them into one file per county,
public/data/counties/<county>.json, plus public/data/index.json:

  A) TID value certifications (Excel, statewide, one file per year)
     https://www.revenue.wi.gov/SLFReportstif/{year}tifcomun.xlsx
     Columns: County, CoMun, TVC, Municipality, TID, Base Yr,
              Current Value, Base Value, Increment

  B) PE-300 TID Annual Reports (DOR Vault public REST API)
     Index:  GET {VAULT}/rest/tidar/comun/comuninformationget/{year}
     Report: GET {VAULT}/rest/core/submission
                 ?subId=TIDAR-{year}-{auth}-{tidnum}-{tidacct}&system=tidar
     Each filing is requested once and kept - see filings.py

  C) Tax Increment Worksheets (PC-202) - see jurisdictions.py

One correct path. Any unexpected shape raises and kills the run.
"""

import io
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import openpyxl
import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

from filings import VAULT, financials, num, submission_id, sync
from jurisdictions import RENUMBERED, attach_jurisdictions

FIRST_VALUE_YEAR = 2019   # xlsx certifications available 2019+
FIRST_REPORT_YEAR = 2018  # PE-300 API available 2018+

VALUES_URL = "https://www.revenue.wi.gov/SLFReportstif/{year}tifcomun.xlsx"
INDEX_URL = VAULT + "/rest/tidar/comun/comuninformationget/{year}"

DATA = Path(__file__).parent / "public" / "data"
# Certification years DOR has taken down, read from a saved copy instead. 2019's workbook has answered 404 since
# October 2026; values_2019.json holds its Marathon County rows as last fetched Aug. 5, 2026. A saved year has no
# other counties' rows, so it can't show that a district spans counties; the years still online do that.
SAVED_VALUES = {2019: Path(__file__).parent / "values_2019.json"}
REQUEST_INTERVAL = 1.0  # seconds from one request to the next

SESSION = requests.Session()
SESSION.headers["User-Agent"] = (
    "WausauPilotReview-TIF-Scorecard/1.0 (civic data; tech@wausaupilotandreview.com)"
)
# DOR occasionally refuses a connection outright (the 2026-07-05 run died on a
# single connect timeout). Retry transient transport and 5xx failures with
# backoff; anything persistent still raises and kills the run.
SESSION.mount("https://", HTTPAdapter(max_retries=Retry(
    total=4, connect=4, read=4, status=4, backoff_factor=2,
    status_forcelist=(429, 500, 502, 503, 504), allowed_methods=("GET", "HEAD"),
)))


_last_request = 0.0


def throttle() -> None:
    """Hold every request to DOR, of any kind, to one per second."""
    global _last_request
    time.sleep(max(0.0, _last_request + REQUEST_INTERVAL - time.monotonic()))
    _last_request = time.monotonic()


def get(url: str, **kwargs) -> requests.Response:
    throttle()
    resp = SESSION.get(url, timeout=60, **kwargs)
    resp.raise_for_status()
    return resp


def clean_code(cell: str) -> str:
    """DOR Excel wraps codes as ='37291' to keep leading zeros. Unwrap."""
    return cell.strip().strip('="')


def certification_published(year: int) -> bool:
    """Certifications post once a year, late summer to fall. 404 = not yet."""
    throttle()
    resp = SESSION.head(VALUES_URL.format(year=year), timeout=60)
    if resp.status_code == 404:
        return False
    resp.raise_for_status()
    return True


def discover_value_years(today) -> list[int]:
    """Every year before this one must exist, online or in SAVED_VALUES; this
    year's file is optional until DOR publishes it (2025's posted 2025-09-26)."""
    years = list(range(FIRST_VALUE_YEAR, today.year))
    if certification_published(today.year):
        years.append(today.year)
    else:
        print(f"[values] {today.year} not yet published", flush=True)
    return years


def fetch_values(year: int) -> list[dict]:
    """Parse one certification workbook, return all rows statewide.

    Statewide because the same physical TID appears once per county portion;
    that repetition is how cross-county districts are detected.
    """
    if year in SAVED_VALUES:
        print(f"[values] {year} (saved copy; DOR took the file down)", flush=True)
        return json.loads(SAVED_VALUES[year].read_text(encoding="utf-8"))
    print(f"[values] {year}", flush=True)
    wb = openpyxl.load_workbook(io.BytesIO(get(VALUES_URL.format(year=year)).content))
    rows = list(wb.active.iter_rows(values_only=True))

    header_idx = next(i for i, r in enumerate(rows) if r and r[0] == "County")
    out = []
    for row in rows[header_idx + 1:]:
        if not row or not isinstance(row[0], str) or not row[0].strip():
            continue
        out.append({
            "year": year,
            "county": row[0].strip(),
            "coMuniCode": clean_code(row[1]),
            "muniType": row[2].split()[0],  # "CITY OF" (2019 vintage) vs "CITY" (2025)
            "municipality": row[3].strip(),
            "tidNumber": clean_code(row[4]),
            "baseYear": num(row[5]),
            "currentValue": num(row[6]),
            "baseValue": num(row[7]),
            "increment": num(row[8]),
        })
    if not out:
        raise RuntimeError(f"no data rows found in {year} certification file")
    return out


def fetch_index(year: int) -> list[dict] | None:
    """Return the statewide TID roster for one report year, or None if DOR
    has not opened that year yet.

    Statewide, not county-filtered: cross-county municipalities (Abbotsford,
    Marshfield) file each TID's PE-300 under a single co-muni code that may
    sit in the neighboring county, so resolution needs the full roster.

    Unopened years answer {"result": "Error"} (next year) or {"result": "Ok"}
    with no subject at all (further out), so "open" means Ok *and* a
    non-empty roster.
    """
    print(f"[index] {year}", flush=True)
    body = get(INDEX_URL.format(year=year)).json()
    roster = (body.get("subject") or {}).get("comunlist") if body.get("result") == "Ok" else None
    if not roster:
        return None

    entries = []
    for muni in roster:
        for tid in muni["tidData"]:
            filed = tid["submissionStatus"] == "Filed"
            if filed and not tid["finalFiledDate"]:
                raise RuntimeError(f"index {year}: {muni['muniName']} {tid['tidnum']} has no filed date")
            entries.append({
                "year": year,
                "county": muni["countyName"],
                "coMuniCode": muni["coMuniCode"],
                "municipality": muni["muniName"],
                "muniType": muni["muniType"],
                "auth": muni["auth"],
                "tidNumber": tid["tidnum"],
                "tidAcct": tid["tidacct"],
                "tidType": tid["tidTypeValue"],
                "tidTypeDesc": tid["tidTypeDesc"],
                "filed": filed,
                "filedDate": tid["finalFiledDate"] if filed else None,
            })
    return entries


def fetch_indexes(today) -> dict[int, list[dict]]:
    """Report year N opens in N+1 (filings post Mar-Jul), so every year through
    today.year - 2 must be open; the two most recent are optional, probed in
    order, stopping at the first that is not."""
    indexes = {}
    for year in range(FIRST_REPORT_YEAR, today.year - 1):
        entries = fetch_index(year)
        if entries is None:
            raise RuntimeError(f"index {year} is required but DOR returned no roster")
        indexes[year] = entries
    for year in (today.year - 1, today.year):
        entries = fetch_index(year)
        if entries is None:
            print(f"[index] {year} not yet open", flush=True)
            break
        indexes[year] = entries
    return indexes


CURRENT_KEY = {f"{old}-{old_tid}": f"{code}-{tid}"
               for (code, tid), (old, old_tid, _) in RENUMBERED.items()}


def district_key(row: dict) -> str:
    """A district's id, under its current code if DOR renumbered it."""
    key = f"{row['coMuniCode']}-{row['tidNumber']}"
    return CURRENT_KEY.get(key, key)


def county_slug(county: str) -> str:
    return county.lower().replace(" ", "-")


def district_record(key: str, county: str, code: str, entries: list[dict],
                    records: dict[str, dict], spanning: set[tuple]) -> dict:
    """One district as one county sees it, from its filing-roster entries."""
    head = entries[-1]  # latest year carries current type/termination info
    district = {
        "id": key,
        "coMuniCode": code,
        "municipality": head["municipality"],
        "muniType": head["muniType"],
        "tidNumber": head["tidNumber"],
        "tidType": head["tidType"],
        "tidTypeDesc": head["tidTypeDesc"],
        "crossCounty": (head["county"] != county
                        or (head["municipality"], head["muniType"],
                            head["tidNumber"]) in spanning),
        "filesUnderCounty": head["county"],
        "createdDate": None,
        "terminationDate": None,
        "lastReportYear": max(e["year"] for e in entries),
        "values": [],
        "financials": [],
    }
    for entry in entries:
        if entry["filed"]:
            record = records[submission_id(entry)]
            district["createdDate"] = record["created"]
            district["terminationDate"] = record["terminates"]
            district["financials"].append(financials(record, entry["year"]))
    return district


def toplines(districts: list[dict], value_year: int) -> dict:
    """Totals over districts, matching toplines() in src/scorecard.js.

    Each district counts once however many counties it crosses: its value
    portions add up, its filing does not. A new district has no filing until
    the year after it is created, so "reported" is the base for shares.
    """
    active: dict[tuple, dict] = {}
    increment = 0
    for d in districts:
        if d["status"] != "active":
            continue
        increment += sum(v["increment"] for v in d["values"] if v["year"] == value_year)
        active[d["municipality"], d["muniType"], d["tidNumber"], d["filesUnderCounty"]] = d
    latest = [d["financials"][-1] for d in active.values() if d["financials"]]
    return {
        "activeCount": len(active),
        "reportedCount": len(latest),
        "shortCount": sum(f["surplus"] < 0 for f in latest),
        "zeroRevenueCount": sum(f["surplus"] < 0 and f["futureProjectRevenue"] == 0 for f in latest),
        "increment": increment,
        "taxCollected": sum(f["taxIncrement"] for f in latest),
        "taxYear": max((f["year"] for f in latest), default=None),
    }


def build() -> tuple[dict[str, dict], dict]:
    """Every county's file by slug, and the index over them."""
    today = datetime.now(timezone.utc).date()
    value_years = discover_value_years(today)
    values = [row for year in value_years for row in fetch_values(year)]
    indexes = fetch_indexes(today)
    report_years = sorted(indexes)
    index = [row for year in report_years for row in indexes[year]]
    records = sync(index, get)

    # A TID spanning counties is certified once per county portion under the
    # same (municipality, type, TID, base year). DOR's auth codes differ per
    # county portion, so certification repetition is the reliable signal.
    counties_by_tid: dict[tuple, set[str]] = {}
    for r in values:
        counties_by_tid.setdefault(
            (r["municipality"], r["muniType"], r["tidNumber"], r["baseYear"]),
            set()).add(r["county"])
    spanning = {k[:3] for k, c in counties_by_tid.items() if len(c) > 1}

    by_filing_key: dict[str, list[dict]] = {}
    by_name: dict[tuple, list[dict]] = {}
    for entry in index:  # already in year order
        by_filing_key.setdefault(district_key(entry), []).append(entry)
        by_name.setdefault((entry["municipality"], entry["muniType"],
                            entry["tidNumber"]), []).append(entry)

    districts: dict[str, dict] = {}
    county_of: dict[str, str] = {}
    for key, entries in by_filing_key.items():
        county_of[key] = entries[0]["county"]
        districts[key] = district_record(key, entries[0]["county"], entries[-1]["coMuniCode"],
                                         entries, records, spanning)

    for row in values:
        key = district_key(row)
        if key not in districts:
            # A county's portion of a TID that files in a neighboring county.
            # Resolve by municipality name + TID number statewide.
            matches = by_name.get((row["municipality"], row["muniType"], row["tidNumber"]), [])
            if len({e["auth"] for e in matches}) != 1:
                raise RuntimeError(f"cannot uniquely resolve filing entity for {key} "
                                   f"({row['municipality']} TID {row['tidNumber']})")
            county_of[key] = row["county"]
            districts[key] = district_record(key, row["county"], row["coMuniCode"],
                                             matches, records, spanning)
        if county_of[key] != row["county"]:
            raise RuntimeError(f"{key} is certified in {row['county']} but files in {county_of[key]}")
        districts[key]["values"].append({
            k: row[k] for k in
            ("year", "baseYear", "currentValue", "baseValue", "increment")
        })

    latest_report_year = max(report_years)
    for key, district in districts.items():
        for series in ("values", "financials"):
            years = [r["year"] for r in district[series]]
            if len(set(years)) != len(years):
                raise RuntimeError(f"{key} has two {series} records for one year")
        district["status"] = ("active" if district["lastReportYear"] == latest_report_year
                              else "terminated")
        district["values"].sort(key=lambda r: r["year"])
    unsplit = attach_jurisdictions(list(districts.values()), values, get)

    generated = datetime.now(timezone.utc).isoformat(timespec="seconds")
    files, listing = {}, []
    for county in sorted(set(county_of.values())):
        slug = county_slug(county)
        members = sorted((d for key, d in districts.items() if county_of[key] == county),
                         key=lambda d: (d["municipality"], d["tidNumber"]))
        files[slug] = {
            "generated": generated,
            "county": county,
            "valueYears": [min(v["year"] for d in members for v in d["values"]), max(value_years)],
            "reportYears": [min(report_years), latest_report_year],
            "unsplit": [u for u in unsplit if county_of[u["id"]] == county],
            "districts": members,
        }
        listing.append({"county": county, "slug": slug, **toplines(members, max(value_years))})
    return files, {
        "generated": generated,
        "valueYear": max(value_years),
        "reportYears": [min(report_years), latest_report_year],
        "statewide": toplines(list(districts.values()), max(value_years)),
        "counties": listing,
    }


def write(path: Path, data: dict) -> None:
    """`generated` means "data as of": a refresh that found nothing new keeps
    the old stamp, so a run only commits when DOR data changed."""
    if path.exists():
        previous = json.loads(path.read_text(encoding="utf-8"))
        if {**data, "generated": previous["generated"]} == previous:
            return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=1), encoding="utf-8", newline="\n")
    print(f"wrote {path.relative_to(DATA)}", flush=True)


def main() -> None:
    files, index = build()
    for slug, data in files.items():
        write(DATA / "counties" / f"{slug}.json", data)
    write(DATA / "index.json", index)
    total = index["statewide"]
    print(f"{len(files)} counties, {total['activeCount']} active districts", flush=True)


if __name__ == "__main__":
    sys.exit(main())
