"""Sanity gate for public/data/: every county file and the index over them.

Runs in the data workflow between fetch and commit, so a catastrophically
wrong DOR file (changed shape, truncated download, missing county) cannot be
committed and deployed. Bounds are deliberately loose — this catches
disasters, not drift. Stdlib only.

    python validate_data.py [--previous path/to/last-committed/public/data]

With --previous, also diffs against the last committed data: counties and
districts never vanish, statuses don't flip en masse (the failure mode if DOR
ever publishes a new report-year roster incrementally), year ranges never go
backwards, and no district loses filed years.
"""

import json
import re
import sys
from datetime import date
from pathlib import Path

DATA = Path("public/data")
FAILURES = []

NUM_VALUE_KEYS = ("year", "currentValue", "baseValue", "increment")
NUM_FIN_KEYS = (
    "year", "taxIncrement", "totalRevenue", "totalExpenditures",
    "futureProjectCosts", "futureProjectRevenue", "endingBalance", "surplus",
)


def check(cond, msg):
    if not cond:
        FAILURES.append(msg)


def load(root):
    index = json.loads((root / "index.json").read_text(encoding="utf-8"))
    files = {p.stem: json.loads(p.read_text(encoding="utf-8"))
             for p in sorted((root / "counties").glob("*.json"))}
    return index, files


def main():
    index, files = load(DATA)
    check([c["slug"] for c in index["counties"]] == sorted(files),
          "index.json and the county files list different counties")
    check(65 <= len(files) <= 72, f"county count suspicious: {len(files)}")
    if FAILURES:
        report()

    listed = {c["slug"]: c for c in index["counties"]}
    for slug, data in files.items():
        check_county(slug, data, listed[slug])
    check_statewide(index, files)

    # The published embed shows this county, so it gets the tighter bounds.
    marathon = listed["marathon"]
    check(30 <= marathon["activeCount"] <= 60,
          f"marathon: active count suspicious: {marathon['activeCount']}")
    check(0.4e9 <= marathon["increment"] <= 5e9,
          f"marathon: increment suspicious: ${marathon['increment']:,.0f}")
    check(5e6 <= marathon["taxCollected"] <= 100e6,
          f"marathon: taxes collected suspicious: ${marathon['taxCollected']:,.0f}")

    check_agreements(json.loads((DATA / "agreements.json").read_text(encoding="utf-8")),
                     {d["id"] for data in files.values() for d in data["districts"]})

    if "--previous" in sys.argv:
        old_index, old_files = load(Path(sys.argv[sys.argv.index("--previous") + 1]))
        check(index["valueYear"] >= old_index["valueYear"], "index: value year went backwards")
        for slug, old in old_files.items():
            check(slug in files, f"{slug}: county vanished from DOR data")
            if slug in files:
                compare(slug, old, files[slug])

    report()


def check_county(slug, data, row):
    check(data["county"].lower().replace(" ", "-") == slug, f"{slug}: county is {data['county']!r}")
    this_year = date.today().year
    for label in ("valueYears", "reportYears"):
        lo, hi = data[label]
        check(2018 <= lo <= hi <= this_year, f"{slug}: {label} out of range: {lo}-{hi}")

    districts = data["districts"]
    unsplit = {(u["id"], u["year"]) for u in data["unsplit"]}
    check(len({d["id"] for d in districts}) == len(districts), f"{slug}: duplicate district ids")
    for d in districts:
        did = f"{slug} {d['id']}"
        check(re.fullmatch(r"\d{5}-\w{3,4}", d["id"]), f"{did}: malformed id")
        check(d["status"] in ("active", "terminated"), f"{did}: bad status {d['status']!r}")
        # Only a district newer than the last filing season has never reported.
        check(d["financials"] or (d["status"] == "active"
                                  and all(v["year"] >= data["reportYears"][1] for v in d["values"])),
              f"{did}: no financials")
        for v in d["values"]:
            for k in NUM_VALUE_KEYS:
                check(type(v[k]) is int, f"{did}: value {k} not numeric")
        for fin in d["financials"]:
            for k in NUM_FIN_KEYS:
                check(type(fin[k]) is int, f"{did}: financial {k} not numeric")
            # The widget shows the outlook as this sum.
            check(fin["futureProjectRevenue"] + fin["endingBalance"] - fin["futureProjectCosts"]
                  == fin["surplus"], f"{did}: {fin['year']} outlook is not revenue + balance - costs")
            split = fin["jurisdictions"]
            # Worksheets begin with the 2023 levy, reported in 2024.
            expected = (fin["year"] >= 2024 and fin["taxIncrement"] > 0
                        and (d["id"], fin["year"]) not in unsplit)
            check((split is not None) == expected,
                  f"{did}: {fin['year']} jurisdiction split missing or unexpected")
            if split is not None:
                check(sum(j["amount"] for j in split) == fin["taxIncrement"],
                      f"{did}: {fin['year']} jurisdictions do not sum to taxes reported")
                check({"county", "municipal", "school", "technical"} <= {j["kind"] for j in split},
                      f"{did}: {fin['year']} split lacks a core jurisdiction")

    # One base value carried on under another number the next year: renumbered,
    # not closed. It belongs in RENUMBERED in jurisdictions.py.
    began = {(d["values"][0]["year"], d["values"][0]["baseValue"]): d["id"] for d in districts if d["values"]}
    for d in districts:
        if d["status"] == "terminated" and d["values"] and d["values"][-1]["baseValue"] > 0:
            end = d["values"][-1]
            heir = began.get((end["year"] + 1, end["baseValue"]))
            check(heir is None, f"{slug} {d['id']}: looks renumbered to {heir}, not closed")

    active = [d for d in districts if d["status"] == "active"]
    check(row["activeCount"] == len(active), f"{slug}: index active count is wrong")
    latest = [d["financials"][-1] for d in active if d["financials"]]
    check(row["reportedCount"] == len(latest), f"{slug}: index reported count is wrong")
    check(row["shortCount"] == sum(f["surplus"] < 0 for f in latest), f"{slug}: index short count is wrong")
    check(row["zeroRevenueCount"] == sum(f["surplus"] < 0 and f["futureProjectRevenue"] == 0 for f in latest),
          f"{slug}: index zero-revenue count is wrong")
    check(row["taxCollected"] == sum(f["taxIncrement"] for f in latest), f"{slug}: index taxes are wrong")
    check(row["increment"] == sum(v["increment"] for d in active for v in d["values"]
                                  if v["year"] == data["valueYears"][1]),
          f"{slug}: index increment is wrong")


def check_statewide(index, files):
    total = index["statewide"]
    rows = index["counties"]
    check(total["increment"] == sum(c["increment"] for c in rows),
          "statewide increment is not the sum of the counties")
    # Cross-county districts sit in more than one county but count once.
    for key in ("activeCount", "reportedCount", "shortCount", "zeroRevenueCount", "taxCollected"):
        check(0.9 * sum(c[key] for c in rows) <= total[key] <= sum(c[key] for c in rows),
              f"statewide {key} out of line with the counties: {total[key]}")
    check(1000 <= total["activeCount"] <= 2500, f"statewide active count suspicious: {total['activeCount']}")
    check(20e9 <= total["increment"] <= 200e9, f"statewide increment suspicious: ${total['increment']:,}")


REQUEST_STATUSES = ("not filed", "filed", "partly fulfilled", "fulfilled", "denied")


def is_date(v):
    try:
        return date.fromisoformat(v).isoformat() == v
    except (TypeError, ValueError):
        return False


def is_text(v):
    return isinstance(v, str) and v.strip() != ""


def is_count(v):
    return type(v) is int and v > 0


def is_url(v):
    return isinstance(v, str) and re.fullmatch(r"https://\S+", v) is not None


def check_agreements(agreements, district_ids):
    """The hand-entered file. null: not established yet. "none": the document
    was read and has no such term. Nothing is published without its source."""
    for did, deals in agreements.items():
        check(did in district_ids, f"agreements: no district {did}")
        check(isinstance(deals, list) and deals, f"agreements {did}: must be a non-empty list")
        for n, deal in enumerate(deals if isinstance(deals, list) else [], 1):
            check_agreement(f"agreements {did} #{n}", deal)


def check_agreement(where, deal):
    def shaped(value, keys, name):
        ok = isinstance(value, dict) and set(value) == set(keys)
        check(ok, f"{where}: {name} must have exactly {', '.join(keys)}")
        return ok

    if not shaped(deal, ("developer", "agreementDate", "publicCommitment", "guarantees",
                         "shortfallClause", "enforcementActions", "sourceUrl",
                         "recordsRequest"), "entry"):
        return
    commitment, guarantees = deal["publicCommitment"], deal["guarantees"]
    if not (shaped(commitment, ("amount", "type"), "publicCommitment")
            and shaped(guarantees, ("minAssessedValue", "jobs", "completionDate"), "guarantees")):
        return
    terms = [
        ("developer", deal["developer"], is_text, False),
        ("agreementDate", deal["agreementDate"], is_date, False),
        ("publicCommitment amount", commitment["amount"], is_count, True),
        ("publicCommitment type", commitment["type"], is_text, True),
        ("minAssessedValue", guarantees["minAssessedValue"], is_count, True),
        ("jobs", guarantees["jobs"], is_count, True),
        ("completionDate", guarantees["completionDate"], is_date, True),
        ("shortfallClause", deal["shortfallClause"], is_text, True),
    ]
    for name, value, valid, may_be_none in terms:
        check(value is None or (value == "none" and may_be_none)
              or (value != "none" and valid(value)), f"{where}: bad {name} {value!r}")
    check(deal["sourceUrl"] is None or is_url(deal["sourceUrl"]),
          f"{where}: sourceUrl must be an https link")
    check(deal["sourceUrl"] is not None or all(value is None for _, value, _, _ in terms),
          f"{where}: terms entered without a sourceUrl")
    check(deal["recordsRequest"] in REQUEST_STATUSES,
          f"{where}: recordsRequest must be one of {', '.join(REQUEST_STATUSES)}")
    check(isinstance(deal["enforcementActions"], list), f"{where}: enforcementActions must be a list")
    for action in deal["enforcementActions"] if isinstance(deal["enforcementActions"], list) else []:
        if shaped(action, ("date", "action", "sourceUrl"), "enforcement action"):
            check(is_date(action["date"]) and is_text(action["action"]) and is_url(action["sourceUrl"]),
                  f"{where}: enforcement action needs a date, an action and an https sourceUrl")


def compare(slug, previous, data):
    new = {d["id"]: d for d in data["districts"]}
    missing = sorted(d["id"] for d in previous["districts"] if d["id"] not in new)
    check(not missing, f"{slug}: districts vanished from DOR data: {missing}")

    # A closure both DOR sources agree on is real, however many land at once:
    # the district left the report roster *and* DOR certified no value for it
    # in the latest value year (seven did in Marathon in 2026). A district
    # missing from the roster but still certified is the incremental-roster
    # failure this guards.
    latest_value_year = data["valueYears"][1]
    confirmed = {d["id"] for d in data["districts"] if d["status"] == "terminated"
                 and all(v["year"] != latest_value_year for v in d["values"])}
    flips = [d["id"] for d in previous["districts"]
             if d["id"] in new and new[d["id"]]["status"] != d["status"]
             and d["id"] not in confirmed]
    check(len(flips) <= 3, f"{slug}: {len(flips)} districts changed status in one refresh: {flips}")

    prev_active = sum(d["status"] == "active" for d in previous["districts"])
    new_active = sum(d["status"] == "active" for d in data["districts"])
    closed = sum(d["status"] == "active" and d["id"] in confirmed for d in previous["districts"])
    check(new_active + closed >= prev_active - 3,
          f"{slug}: active count dropped {prev_active} -> {new_active} ({closed} confirmed closed)")

    for label in ("valueYears", "reportYears"):
        check(data[label][1] >= previous[label][1],
              f"{slug}: {label} went backwards: {previous[label]} -> {data[label]}")

    for d in previous["districts"]:
        if d["id"] in new:
            check(len(new[d["id"]]["financials"]) >= len(d["financials"]),
                  f"{slug} {d['id']}: filed years dropped from {len(d['financials'])} "
                  f"to {len(new[d['id']]['financials'])}")


def report():
    if FAILURES:
        print(f"FAILED — {len(FAILURES)} problem(s):")
        for msg in FAILURES:
            print(f"  - {msg}")
        sys.exit(1)
    print("public/data passes all sanity checks")
    sys.exit(0)


if __name__ == "__main__":
    main()
