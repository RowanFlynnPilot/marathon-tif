"""
On-disk store of PE-300 filings: data/filings/{report year}.json.

DOR has some 10,700 filings and adds about 1,400 a year, so each is kept once
requested. Two things make the next run request it again:

- The index's filed date changed.
- It was fetched before amendments closed. DOR does not move the filed date
  when a municipality amends, and nothing else in the index says so, but none
  of the 2018-2025 filings was amended after December 31 of the year it was
  due. So the first run of January re-requests the report year just closed,
  once: `fetched` then falls after the close.

A record holds the fetch date, the filing's dates and its nonzero dollar boxes, under DOR's own
field names. Preparer names, email addresses and IP addresses are in DOR's
response but are never stored.
"""

import json
from datetime import date, datetime
from pathlib import Path

VAULT = "https://ww2.revenue.wi.gov/VaultPublic"
SUBMISSION_URL = VAULT + "/rest/core/submission"
STORE = Path(__file__).parent / "data" / "filings"
SAVE_EVERY = 100  # filings between writes, so an interrupted run resumes

# Boxes the scorecard reads. These must parse; anything else raises.
AMOUNTS = {
    "beginningBalance": "sec1BeginingBalance",
    "capitalExpenditures": "sec2CapitalExp",
    "adminCosts": "sec2Admin",
    "debtPrincipal": "sec2PrincipalCosts",
    "debtInterest": "sec2InterestCharges",
    "totalExpenditures": "sec2TotalExp",
    "taxIncrement": "sec3TaxIncrement",
    "debtProceeds": "sec3DebtProceed",
    "totalRevenue": "sec3TotalRevenue",
    "futureProjectCosts": "sec4ProjectCosts",
    "futureProjectRevenue": "sec4ProjectRevenue",
    "endingBalance": "sec4EndingBalance",
    "surplus": "sec4Surplus",
}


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


def mdy_to_iso(value: str | None) -> str | None:
    """Vault dates arrive as MM/DD/YYYY or MM-DD-YYYY; "N/A" is DOR's null."""
    if not value or value == "N/A":
        return None
    return datetime.strptime(value.replace("-", "/"), "%m/%d/%Y").date().isoformat()


def submission_id(entry: dict) -> str:
    return f"TIDAR-{entry['year']}-{entry['auth']}-{entry['tidNumber']}-{entry['tidAcct']}"


def is_current(record: dict | None, entry: dict) -> bool:
    """Whether a stored filing can stand without asking DOR again."""
    if record is None or record["filed"] != entry["filedDate"]:
        return False
    # Report year N is due, and amended, in N + 1. January 1 itself does not
    # count as closed: a runner's UTC clock reaches it while Wisconsin is still
    # in December.
    closed = f"{entry['year'] + 2}-01-01"
    return date.today().isoformat() <= closed or record["fetched"] > closed


def distill(body: dict, sub_id: str, filed_date: str) -> dict:
    if body["result"] != "Ok":
        raise RuntimeError(f"submission {sub_id} returned {body['result']}")
    subject = body["subject"]
    if subject["submissionId"] != sub_id:
        raise RuntimeError(f"asked for {sub_id}, got {subject['submissionId']}")
    form = subject["data"]["formData"]
    # Vault serializes only touched form boxes; an absent key means no activity
    boxes = {key: num(form.get(key, 0)) for key in AMOUNTS.values()}
    boxes.update((k, v) for k, v in form.items()
                 if k.startswith("sec") and type(v) is int and k not in boxes)
    return {
        "fetched": date.today().isoformat(),
        "filed": filed_date,
        "type": subject["submissionType"],
        "submitted": subject["submitTime"],
        "created": mdy_to_iso(form["tid"]["createdDate"]),
        "terminates": mdy_to_iso(form["tid"]["terminatedDate"]),
        "boxes": {k: v for k, v in sorted(boxes.items()) if v != 0},
    }


def load(year: int) -> dict[str, dict]:
    path = STORE / f"{year}.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def save(year: int, records: dict[str, dict]) -> None:
    """One filing per line, sorted, so a refresh's diff shows what changed."""
    STORE.mkdir(parents=True, exist_ok=True)
    lines = ",\n".join(f"{json.dumps(k)}:{json.dumps(records[k], separators=(',', ':'))}"
                       for k in sorted(records))
    partial = STORE / f"{year}.json.partial"
    partial.write_text("{\n" + lines + "\n}\n", encoding="utf-8", newline="\n")
    partial.replace(STORE / f"{year}.json")


def sync(entries: list[dict], get) -> dict[str, dict]:
    """Bring the store up to date with these index entries; return all records."""
    filed = [e for e in entries if e["filed"]]
    store = {year: load(year) for year in sorted({e["year"] for e in filed})}
    wanted = [e for e in filed
              if not is_current(store[e["year"]].get(submission_id(e)), e)]
    print(f"[filings] {len(filed)} filed, {len(wanted)} to request", flush=True)

    unsaved: set[int] = set()
    try:
        for done, entry in enumerate(wanted, 1):
            sub_id = submission_id(entry)
            body = get(SUBMISSION_URL, params={"subId": sub_id, "system": "tidar"}).json()
            store[entry["year"]][sub_id] = distill(body, sub_id, entry["filedDate"])
            unsaved.add(entry["year"])
            if done % SAVE_EVERY == 0:
                print(f"[filings] {done}/{len(wanted)}", flush=True)
                for year in unsaved:
                    save(year, store[year])
                unsaved.clear()
    finally:
        for year in unsaved:
            save(year, store[year])
    return {sub_id: r for records in store.values() for sub_id, r in records.items()}


def financials(record: dict, year: int) -> dict:
    return {"year": year, **{name: record["boxes"].get(key, 0) for name, key in AMOUNTS.items()}}
