"""
Marathon County TIF Scorecard - data fetcher.

Pulls two Wisconsin DOR sources and merges them into data/districts.json:

  A) TID value certifications (Excel, statewide, one file per year)
     https://www.revenue.wi.gov/SLFReportstif/{year}tifcomun.xlsx
     Columns: County, CoMun, TVC, Municipality, TID, Base Yr,
              Current Value, Base Value, Increment

  B) PE-300 TID Annual Reports (DOR Vault public REST API)
     Index:  GET {VAULT}/rest/tidar/comun/comuninformationget/{year}
     Report: GET {VAULT}/rest/core/submission
                 ?subId=TIDAR-{year}-{auth}-{tidnum}-{tidacct}&system=tidar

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

COUNTY = "MARATHON"
FIRST_VALUE_YEAR = 2019   # xlsx certifications available 2019+
FIRST_REPORT_YEAR = 2018  # PE-300 API available 2018+

VALUES_URL = "https://www.revenue.wi.gov/SLFReportstif/{year}tifcomun.xlsx"
VAULT = "https://ww2.revenue.wi.gov/VaultPublic"
INDEX_URL = VAULT + "/rest/tidar/comun/comuninformationget/{year}"
SUBMISSION_URL = VAULT + "/rest/core/submission"

OUT_PATH = Path(__file__).parent / "public" / "data" / "districts.json"
# Certification years DOR has taken down, read from a saved copy instead. 2019's workbook has answered 404 since
# October 2026; values_2019.json holds its Marathon County rows as last fetched Aug. 5, 2026. A saved year has no
# other counties' rows, so it can't show that a district spans counties; the years still online do that.
SAVED_VALUES = {2019: Path(__file__).parent / "values_2019.json"}
REQUEST_PAUSE = 0.2  # seconds between Vault API calls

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


def get(url: str, **kwargs) -> requests.Response:
    resp = SESSION.get(url, timeout=60, **kwargs)
    resp.raise_for_status()
    return resp


def num(value) -> int:
    """PE-300 amounts arrive as ints; accept numeric strings, reject anything else."""
    if isinstance(value, bool):
        raise TypeError(f"boolean where number expected: {value!r}")
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        return round(value)
    if isinstance(value, str):
        stripped = value.strip().replace(",", "")
        if stripped == "":
            return 0  # untouched amount box on a filed form means no activity
        if stripped.lstrip("-").isdigit():
            return int(stripped)
    raise TypeError(f"unparseable amount: {value!r}")


def clean_code(cell: str) -> str:
    """DOR Excel wraps codes as ='37291' to keep leading zeros. Unwrap."""
    return cell.strip().strip('="')


def mdy_to_iso(value: str | None) -> str | None:
    """Vault dates arrive as MM/DD/YYYY or MM-DD-YYYY; "N/A" is DOR's null."""
    if not value or value == "N/A":
        return None
    return datetime.strptime(value.replace("-", "/"), "%m/%d/%Y").date().isoformat()


def certification_published(year: int) -> bool:
    """Certifications post once a year, late summer to fall. 404 = not yet."""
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
                "filed": tid["submissionStatus"] == "Filed",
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


def fetch_report(entry: dict) -> dict:
    """Fetch one PE-300 submission and extract the scorecard fields."""
    sub_id = (f"TIDAR-{entry['year']}-{entry['auth']}"
              f"-{entry['tidNumber']}-{entry['tidAcct']}")
    body = get(SUBMISSION_URL, params={"subId": sub_id, "system": "tidar"}).json()
    if body["result"] != "Ok":
        raise RuntimeError(f"submission {sub_id} returned {body['result']}")

    fd = body["subject"]["data"]["formData"]

    def amt(key: str) -> int:
        # Vault serializes only touched form boxes; absent key means no activity
        return num(fd.get(key, 0))

    return {
        "year": entry["year"],
        "beginningBalance": amt("sec1BeginingBalance"),
        "capitalExpenditures": amt("sec2CapitalExp"),
        "adminCosts": amt("sec2Admin"),
        "debtPrincipal": amt("sec2PrincipalCosts"),
        "debtInterest": amt("sec2InterestCharges"),
        "totalExpenditures": amt("sec2TotalExp"),
        "taxIncrement": amt("sec3TaxIncrement"),
        "debtProceeds": amt("sec3DebtProceed"),
        "totalRevenue": amt("sec3TotalRevenue"),
        "futureProjectCosts": amt("sec4ProjectCosts"),
        "futureProjectRevenue": amt("sec4ProjectRevenue"),
        "endingBalance": amt("sec4EndingBalance"),
        "surplus": amt("sec4Surplus"),
        "createdDate": mdy_to_iso(fd["tid"]["createdDate"]),
        "terminationDate": mdy_to_iso(fd["tid"]["terminatedDate"]),
    }


def build() -> dict:
    today = datetime.now(timezone.utc).date()
    value_years = discover_value_years(today)
    values = [row for year in value_years for row in fetch_values(year)]
    indexes = fetch_indexes(today)
    report_years = sorted(indexes)
    index = [row for year in report_years for row in indexes[year]]

    districts: dict[str, dict] = {}
    all_values, values = values, [r for r in values if r["county"] == COUNTY]
    if not values:
        raise RuntimeError(f"no {COUNTY} rows in certification files")

    # A TID spanning counties is certified once per county portion under the
    # same (municipality, type, TID, base year). DOR's auth codes differ per
    # county portion, so certification repetition is the reliable signal.
    counties_by_tid: dict[tuple, set[str]] = {}
    for r in all_values:
        counties_by_tid.setdefault(
            (r["municipality"], r["muniType"], r["tidNumber"], r["baseYear"]),
            set()).add(r["county"])
    spanning = {k[:3] for k, c in counties_by_tid.items() if len(c) > 1}

    def ingest(key: str, entries: list[dict], marathon_code: str) -> None:
        """Create one district from its filing-roster entries and pull reports."""
        head = entries[-1]  # latest year carries current type/termination info
        district = districts[key] = {
            "id": key,
            "coMuniCode": marathon_code,
            "municipality": head["municipality"],
            "muniType": head["muniType"],
            "tidNumber": head["tidNumber"],
            "tidType": head["tidType"],
            "tidTypeDesc": head["tidTypeDesc"],
            "crossCounty": (head["county"] != COUNTY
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
            if not entry["filed"]:
                continue
            print(f"[report] {entry['year']} {key}", flush=True)
            financials = fetch_report(entry)
            district["createdDate"] = financials.pop("createdDate")
            district["terminationDate"] = financials.pop("terminationDate")
            district["financials"].append(financials)
            time.sleep(REQUEST_PAUSE)

    by_filing_key: dict[str, list[dict]] = {}
    for entry in index:
        by_filing_key.setdefault(
            f"{entry['coMuniCode']}-{entry['tidNumber']}", []).append(entry)

    for key, entries in by_filing_key.items():
        if entries[0]["county"] == COUNTY:
            ingest(key, sorted(entries, key=lambda e: e["year"]), entries[0]["coMuniCode"])

    for row in values:
        key = f"{row['coMuniCode']}-{row['tidNumber']}"
        if key not in districts:
            # Marathon-portion value row for a TID that files in a neighboring
            # county. Resolve by municipality name + TID number statewide.
            matches = [e for e in index
                       if e["municipality"] == row["municipality"]
                       and e["muniType"] == row["muniType"]
                       and e["tidNumber"] == row["tidNumber"]]
            if len({e["auth"] for e in matches}) != 1:
                raise RuntimeError(f"cannot uniquely resolve filing entity for {key} "
                                   f"({row['municipality']} TID {row['tidNumber']})")
            ingest(key, sorted(matches, key=lambda e: e["year"]), row["coMuniCode"])

        districts[key]["values"].append({
            k: row[k] for k in
            ("year", "baseYear", "currentValue", "baseValue", "increment")
        })

    latest_report_year = max(report_years)
    for district in districts.values():
        district["status"] = ("active" if district["lastReportYear"] == latest_report_year
                              else "terminated")
        district["values"].sort(key=lambda r: r["year"])
        district["financials"].sort(key=lambda r: r["year"])

    return {
        "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "county": COUNTY,
        "valueYears": [min(value_years), max(value_years)],
        "reportYears": [min(report_years), max(report_years)],
        "districts": sorted(districts.values(),
                            key=lambda d: (d["municipality"], d["tidNumber"])),
    }


def main() -> None:
    data = build()
    if OUT_PATH.exists():
        previous = json.loads(OUT_PATH.read_text())
        # `generated` means "data as of": a refresh that found nothing new keeps
        # the old stamp, so the monthly run only commits when DOR data changed.
        if all(previous.get(k) == data[k]
               for k in ("county", "valueYears", "reportYears", "districts")):
            data["generated"] = previous["generated"]
            print(f"no changes since {previous['generated']}", flush=True)
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(data, indent=1))
    active = sum(1 for d in data["districts"] if d["status"] == "active")
    print(f"wrote {OUT_PATH}: {len(data['districts'])} districts "
          f"({active} active), {sum(len(d['financials']) for d in data['districts'])} "
          f"annual reports", flush=True)


if __name__ == "__main__":
    sys.exit(main())
