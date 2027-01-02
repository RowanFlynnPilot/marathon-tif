"""
Who each district's increment taxes would otherwise have gone to.

DOR's Tax Increment Worksheet (Form PC-202, one PDF per levy year, every
municipality with a positive increment) gives the levy rate of each
overlying jurisdiction. A district's certified increment times those rates
is what the worksheet puts on each jurisdiction; those shares are applied to
the tax increment the municipality actually reported on its PE-300, so the
parts always sum to the filed total. The unscaled worksheet amount is kept
beside it, because the two do not always agree.

Taxes levied in year N are collected, and reported, in N + 1.
"""

import io
import re

import openpyxl
import pymupdf

FIRST_LEVY_YEAR = 2023  # earliest worksheet report DOR has online

WORKSHEET_URL = "https://www.revenue.wi.gov/SLFReportscotvc/TIW-{year}.pdf"
SPLIT_URL = "https://www.revenue.wi.gov/SLFReportstif/{year}tif{kind}.xlsx"

# Districts DOR renumbered when a town became a village or its land changed
# hands: current (co-muni code, TID) -> the code certified through the given
# levy year. Each pair has one base value, creation date and continuous fund
# balance (Lac La Belle has yet to file; its base and increment carry on), and
# none is on DOR's lists of terminated districts. The scorecard shows each as
# one district under the current code. validate_data.py stops on a new one.
RENUMBERED = {
    ("37168", "001"): ("37068", "001A", 2023),  # Rib Mountain
    ("67149", "001"): ("67010", "001A", 2022),  # Lisbon
    ("44122", "001"): ("44022", "001A", 2020),  # Greenville
    ("13225", "015"): ("13032", "002O", 2022),  # Town of Madison, to Fitchburg
    ("67146", "001"): ("67022", "001A", 2025),  # Town of Oconomowoc, to Lac La Belle
}

# Municipalities whose worksheet does not use the values DOR certified, by levy
# year. Their districts' taxes are left unsplit and listed under `unsplit`;
# any mismatch not named here stops the run.
UNTIED = {
    (2023, "64153"),  # Mukwonago, Walworth County portion: off by $150,046
    (2024, "64153"),  # the same: off by $1,840,157
    (2024, "30171"),  # Paddock Lake, its lake district: off by $71,000
}
UNTIED_REASON = "worksheet values differ from the values DOR certified"

# Some municipalities report taxes for a levy year in which DOR certified no
# positive increment, usually a new district's first. Nothing divides those.
NO_INCREMENT_REASON = "DOR certified no increment for the {} levy"

SECTIONS = {
    "1. County": "county",
    "2. Special Districts": "special",
    "3. Tax District": "municipal",
    "4. School Districts": "school",
    "5. Technical College": "technical",
    "6. Tax Increment Total": "total",
}
AMOUNT = re.compile(r"-?\$?-?[\d,]*\.?\d+(E-?\d+)?")


def squash(text: str) -> str:
    return " ".join(text.split())


def name_key(name: str) -> str:
    """The certification files cut jurisdiction names at 40 characters."""
    return name[:40].strip()


def to_float(text: str) -> float:
    return float(re.sub(r"[$,]", "", text))


def parse_worksheet_page(lines: list[str]) -> tuple[str, list[dict]]:
    """One municipality's worksheet: its co-muni code and jurisdiction rows.

    The PDF's text runs one value per line, each row being a name (possibly
    wrapped) followed by columns A-F.
    """
    start = next(i for i, x in enumerate(lines) if x in ("ORIGINAL", "AMENDED"))
    code = lines[start + 1]
    if not re.fullmatch(r"\d{5}", code):
        raise RuntimeError(f"worksheet has no co-muni code: {code!r}")

    rows, section, name, nums = [], None, [], []
    for line in lines[lines.index("Taxing Jurisdiction") + 1:]:
        heading = next((v for k, v in SECTIONS.items() if line.startswith(k)), None)
        if heading:
            if name or nums:
                raise RuntimeError(f"worksheet {code}: incomplete {section} row {name} {nums}")
            section = heading
        elif line in ("/", "=", "X"):
            continue
        elif AMOUNT.fullmatch(line) and (nums or "$" in line):
            nums.append(to_float(line))
            if section != "total" and len(nums) == 6:
                levy, _, rate, with_tid, _, increment = nums
                rows.append({
                    "kind": section, "name": " ".join(name), "rate": rate,
                    "value": with_tid - nums[1], "tax": increment,
                })
                # Rates print to nine decimals, so a large tax base rounds more.
                if abs(rate * (with_tid - nums[1]) - increment) > 1 + with_tid * 1e-9:
                    raise RuntimeError(f"worksheet {code}: rate and increment disagree: {rows[-1]}")
                name, nums = [], []
        elif nums:
            raise RuntimeError(f"worksheet {code}: unexpected text in {section} row: {line!r}")
        else:
            name.append(line)

    if section != "total" or len(nums) != 3:
        raise RuntimeError(f"worksheet {code}: no total line")
    if abs(sum(r["tax"] for r in rows) - nums[2]) > 0.05:
        raise RuntimeError(f"worksheet {code}: rows do not sum to the printed total {nums[2]}")
    for kind in ("county", "municipal", "technical"):
        if sum(r["kind"] == kind for r in rows) != 1:
            raise RuntimeError(f"worksheet {code}: expected exactly one {kind} row")
    if not any(r["kind"] == "school" for r in rows):
        raise RuntimeError(f"worksheet {code}: no school district row")
    return code, rows


def fetch_worksheets(year: int, get) -> dict[str, list[dict]]:
    print(f"[worksheets] {year}", flush=True)
    out = {}
    with pymupdf.open(stream=get(WORKSHEET_URL.format(year=year)).content, filetype="pdf") as pdf:
        for page in pdf:
            lines = [s for s in map(squash, page.get_text().split("\n")) if s]
            if "Report Type" not in lines:
                continue  # second page of each filing: preparer and signature
            if str(year) not in lines:
                raise RuntimeError(f"worksheet report {year} has a page for another year")
            code, rows = parse_worksheet_page(lines)
            if code in out:
                raise RuntimeError(f"worksheet {year}: {code} appears twice")
            out[code] = rows
    if not out:
        raise RuntimeError(f"no worksheets found in the {year} report")
    return out


def fetch_split(year: int, kind: str, get) -> dict[tuple[str, str], dict[str, int]]:
    """Certified increment by (co-muni code, TID) and jurisdiction name.

    kind is "sch" (school districts) or "spl" (special districts). Where a TID
    spans jurisdictions and one piece lost value, Net Adjustment replaces the
    increment. A TID with a negative increment adds nothing to a levy.
    """
    print(f"[split] {year} {kind}", flush=True)
    wb = openpyxl.load_workbook(io.BytesIO(get(SPLIT_URL.format(year=year, kind=kind)).content))
    rows = list(wb.active.iter_rows(values_only=True))
    header_idx = next(i for i, r in enumerate(rows) if len(r) > 3 and squash(str(r[3])) == "CoMun")
    header = [squash(str(c)) for c in rows[header_idx][:12]]
    if header[6] not in ("TID", "TID #") or header[10:] != ["Increment", "Net Adjustment"]:
        raise RuntimeError(f"{year}tif{kind} columns changed: {header}")

    out: dict[tuple[str, str], dict[str, int]] = {}
    for row in rows[header_idx + 1:]:
        if not isinstance(row[3], str) or not row[3].strip():
            continue
        increment = row[10] if row[11] is None else row[11]
        if not isinstance(increment, int):
            raise TypeError(f"{year}tif{kind}: unparseable increment {increment!r}")
        parts = out.setdefault((row[3].strip().strip('="'), row[6].strip().strip('="')), {})
        name = name_key(squash(row[0]))
        parts[name] = parts.get(name, 0) + max(increment, 0)
    if not out:
        raise RuntimeError(f"no data rows found in {year}tif{kind}")
    return out


def apportion(total: int, weights: list[float]) -> list[int]:
    """Split whole dollars by weight, largest remainders first."""
    exact = [total * w / sum(weights) for w in weights]
    parts = [int(x) for x in exact]
    by_remainder = sorted(range(len(parts)), key=lambda i: exact[i] - parts[i], reverse=True)
    for i in by_remainder[:total - sum(parts)]:
        parts[i] += 1
    if sum(parts) != total:
        raise RuntimeError(f"jurisdiction amounts sum to {sum(parts)}, not {total}")
    return parts


class LevyYear:
    """Rates and certified increments for one levy year."""

    def __init__(self, year: int, all_values: list[dict], get):
        self.year = year
        self.worksheets = fetch_worksheets(year, get)
        self.splits = {"school": fetch_split(year, "sch", get),
                       "special": fetch_split(year, "spl", get)}
        self.all_values = all_values
        self.certified = [r for r in all_values if r["year"] == year]
        self.tied: set[str] = set()

    def check_ties(self, code: str) -> None:
        """Every value on a worksheet must be the one DOR certified, which is
        rounded to the nearest $100."""
        if code in self.tied:
            return
        for row in self.worksheets[code]:
            if row["kind"] in self.splits:
                certified = sum(parts.get(name_key(row["name"]), 0)
                                for (c, _), parts in self.splits[row["kind"]].items() if c == code)
            else:
                certified = sum(max(r["increment"], 0) for r in self.certified
                                if r["coMuniCode"] == code)
            if abs(certified - row["value"]) > 101:
                raise RuntimeError(f"levy {self.year} {code} {row['name']}: worksheet value "
                                   f"{row['value']:,.0f} but DOR certified {certified:,}")
        self.tied.add(code)

    def portions(self, code: str, tid: str, created: str) -> list[dict]:
        """A district's certified values with an increment to levy on. One
        spanning counties is certified, and levied on, once per county portion;
        its PE-300 covers all of them.

        Empty when DOR certified no positive increment that year. No certified
        value at all is only possible for a district created that year or
        later; for an older one it means the district was renumbered.
        """
        if (code, tid) in RENUMBERED:
            old_code, old_tid, last_year = RENUMBERED[code, tid]
            if self.year <= last_year:
                code, tid = old_code, old_tid
        def identity(r):
            return r["municipality"], r["muniType"], r["tidNumber"], r["baseYear"]

        # A county portion can be certified in some years and not others, so
        # identify the district from every year.
        own = {identity(r) for r in self.all_values
               if r["coMuniCode"] == code and r["tidNumber"] == tid}
        rows = [r for r in self.certified if identity(r) in own]
        if len({r["coMuniCode"] for r in rows}) != len(rows):
            raise RuntimeError(f"levy {self.year}: {code}-{tid} certified twice in one county")
        if not rows and int(created[:4]) < self.year:
            raise RuntimeError(f"levy {self.year}: no certified value for {code}-{tid}")
        return [r for r in rows if r["increment"] > 0]

    def taxes(self, portions: list[dict]) -> dict[tuple[str, str], float]:
        """Worksheet taxes on one district, by (kind, jurisdiction name)."""
        out: dict[tuple[str, str], float] = {}
        for portion in portions:
            self.check_ties(portion["coMuniCode"])
            key = (portion["coMuniCode"], portion["tidNumber"])
            unused = {k: {n for n, v in s.get(key, {}).items() if v > 0}
                      for k, s in self.splits.items()}
            for row in self.worksheets[portion["coMuniCode"]]:
                kind, name = row["kind"], row["name"]
                if kind in self.splits:
                    value = self.splits[kind].get(key, {}).get(name_key(name), 0)
                    unused[kind].discard(name_key(name))
                else:
                    value = portion["increment"]
                if value * row["rate"] > 0:
                    out[kind, name] = out.get((kind, name), 0.0) + value * row["rate"]
            if any(unused.values()):
                raise RuntimeError(f"levy {self.year} {key}: no worksheet rate for {unused}")
        return out


def attach_jurisdictions(districts: list[dict], all_values: list[dict], get) -> list[dict]:
    """Add `worksheetIncrement` and `jurisdictions` to every filing; return the
    filings that could not be split, as {id, year, reason}.

    Both are null for report years before the first worksheet, and where the
    levy that year produced no taxes to divide.
    """
    levies: dict[int, LevyYear] = {}
    unsplit = []
    for district in districts:
        for filing in district["financials"]:
            filing["worksheetIncrement"] = filing["jurisdictions"] = None
            levy_year = filing["year"] - 1
            if levy_year < FIRST_LEVY_YEAR or filing["taxIncrement"] == 0:
                continue
            if levy_year not in levies:
                levies[levy_year] = LevyYear(levy_year, all_values, get)
            portions = levies[levy_year].portions(
                district["coMuniCode"], district["tidNumber"], district["createdDate"])
            if not portions:
                unsplit.append({"id": district["id"], "year": filing["year"],
                                "reason": NO_INCREMENT_REASON.format(levy_year)})
                continue
            if any((levy_year, p["coMuniCode"]) in UNTIED for p in portions):
                unsplit.append({"id": district["id"], "year": filing["year"],
                                "reason": UNTIED_REASON})
                continue
            taxes = levies[levy_year].taxes(portions)
            if not taxes:
                raise RuntimeError(f"{district['id']} {filing['year']}: every worksheet rate is zero")
            amounts = apportion(filing["taxIncrement"], list(taxes.values()))
            filing["worksheetIncrement"] = round(sum(taxes.values()))
            filing["jurisdictions"] = [
                {"kind": kind, "name": name, "amount": amount}
                for (kind, name), amount in zip(taxes, amounts)]
    return unsplit
