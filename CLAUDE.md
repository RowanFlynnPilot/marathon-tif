# marathon-tif

TIF scorecard for Wausau Pilot & Review: is tax increment financing in Marathon
County paying off? Marathon is the default; every Wisconsin county with a
district is included. District-by-district performance from Wisconsin DOR public
data. Zero scraping risk — one direct Excel download and one public JSON API.

## Pipeline

`fetch_tif_data.py` → `public/data/index.json` + `public/data/counties/<county>.json`
(statewide, 71 counties) → React 18/Vite widget →
GitHub Pages → WordPress iframe. Data cron
(`.github/workflows/update-data.yml`) fires daily at 09:00 UTC but a `gate`
job does real work only on Mondays — or on any day while a failure issue is
open, so a blocked run retries the next day instead of waiting a week: fetch → sanity gate
(`validate_data.py --previous`, which also diffs against the last commit) →
commit only if DOR data changed → **explicitly dispatch** the Pages build
(`.github/workflows/deploy.yml`). The explicit dispatch is load-bearing:
pushes made with `GITHUB_TOKEN` never trigger other workflows (GitHub's
recursion guard) — the 2026-08-05 refresh pushed fine and never deployed.
Human pushes to `main` trigger the deploy normally. `workflow_dispatch` on the
data workflow takes a `deploy` input to force a redeploy.

Year ranges are discovered, not hardcoded: every certification year before the
current one is required, the current year is optional until DOR publishes it
(404 = not yet; 2025's posted 2025-09-26); report years through `year − 2` are
required, the two most recent optional. A year DOR takes down is read from a saved copy named in `SAVED_VALUES`
(2019, gone since October 2026: `values_2019.json`, Marathon rows only). `generated` means "data as of" — an
unchanged refresh keeps the old stamp, so a data commit always means real
change. A failed run opens (or comments on) a `TIF data refresh failed` issue;
the next successful run closes it, so an open issue means a sustained problem.
That issue is **load-bearing, not just a notification**: its open/closed state
is what tells the daily gate whether to retry. Don't close one by hand while
the underlying problem stands.

## Widget

Single page, no router. `?county=<slug>` picks the county (none = Marathon, the
published embed) and `?county=statewide` shows the ranking, `src/Statewide.jsx`,
from `index.json` and the county outlines. `src/App.jsx` (load, county-ledger toplines, sort
state) → `src/District.jsx` (row + drilldown) → `src/scorecard.js` (all
derivations — raw facts stay in the JSON, display logic lives here only).
Hand-rolled SVG charts, zero chart dependencies. WPR design system: teal
`#3A867C`, cream `#f6f2e9`, Newsreader display (one weight, 600:
heavier read as overwhelming), Public Sans body, JetBrains
Mono for figures.

County pages open on `src/Outlook.jsx`, which draws every active district that
has filed in one of three forms the reader switches between (layouts in
`src/chartLayouts.js`, one box per district so each form morphs into the next).
Heights share a square-root scale in all three. **Skyline** (the default): bars
from break-even, furthest ahead to furthest short, width by increment plus a
minimum. **Bubbles**: by scheduled end year, area proportional to increment; the
value is the end of the stem, the circle's near edge, so none straddles the line.
**Paths**: one line per district by report year. Clicking a district opens its
row; `src/DistrictTip.jsx` is the tooltip. The charts are pointer-only on
purpose; the list below is the keyboard and screen-reader route to the same
figures. Counties with no filed active district (Iron, Marquette) show no chart.
Where one district is all a county has ever had in these years (Florence, Forest),
Skyline is a bar per report year instead (`yearly`), and Play adds them left to
right. Ashland and Bayfield have one filed active district now but had others, so
they keep the usual form.

Play (or the slider) runs that chart from the first certified value to today
(`timeline` in `scorecard.js`). A past year shows the districts still open after
that year's reports, judged by those reports, sized by the value certified the
next year, and placed by the end dates now on file, since the data keeps only
the latest. The last stop is always today's chart. The page opens on today's own
scale and widens to fit every year only once a reader moves through them.

An Ahead or Short district's details show the verdict as its filed sum
(`src/Arithmetic.jsx`); `validate_data.py` stops the run if any filing's sum does
not hold. Below it, `src/Worth.jsx` draws the latest certified value as one bar, base
plus increment; where value is under the base, the missing part is a dashed outline.

**Short is often a $0 in the projected-revenue box**, not a projection that falls
short: 5 of Marathon's 9 and about 6 in 10 statewide, most of them still
collecting taxes. DOR's data can't tell a blank box from a typed zero. County
headlines and those districts' details say so (`zeroRevenue`), as do the statewide
headline and map tooltips (`zeroRevenueCount`); keep them all.

`src/TaxBand.jsx`, under the county totals, splits the latest year's taxes by kind
of jurisdiction (`countySplit`, over the same districts as the total above it).
Each kind is a column as wide as its share, stacked with the governments in it, so
areas share one scale; the percent stands above the column because it is the
kind's, not the largest government's. Hover for the tooltip; selecting
a kind opens it to the full width as tiles (`tiles` in `chartLayouts.js`), one per
government; the rows below
open to the full list, which is the keyboard and screen-reader route. Keep its
caveat: these are each jurisdiction's rates applied to the increment, not what it
would have received without the districts. Taxes that can't be split show as "Not
divided". No band where nothing was split (Bayfield, Forest, Iron, Marquette).
County pages only: `index.json` has no split.

The statewide page opens on `src/WisconsinMap.jsx`: counties shaded by the share
of reported districts that are short, binned on the same whole percent the table
shows. Clicking one opens it; the ranking table is the keyboard and
screen-reader route. Its headings sort it, a row opens its county at the top of the
page, its stripe is the county's map shade, and Marathon's row is tinted. A clicked county grows to fill the map while its data loads, then
its page opens with the outline in the same spot and the bars build over
it, left to right as for any county (`openFromMap` in `App.jsx`, `landing` in `Outlook.jsx`); returning zooms back
out. The table, the picker and reduced-motion readers skip the zoom in. Outlines are `src/wisconsin.json`, written once by
`build_map.py` from Census boundaries (public domain). Menominee has no district
on record, hence 71 counties in the data and 72 on the map. County pages offer
"Return to state map" only to readers who have been there this visit, so the
published Marathon embed opens without it.

Districts are one joined table under a single header whose headings sort it; phones
drop the header for a sort menu and label each figure. The filter shows one group at
a time (All is every active district), and Closed is the only view with terminated
ones. The bar under "Ends" runs from creation to scheduled end on one calendar per
county (`lifeSpan`, `lifeBar` in `scorecard.js`), marked at today. "Group by community" (off by default, hidden where a county has one community)
gathers rows under headings (`byCommunity`), keyed by co-muni code because a city and a
town can share a name. Subtotals cover the rows shown, only where there are two or
more; outlooks are counted as Short, never added up, since one district's surplus
does not cover another's gap. Closed has none: its last values are from different years.
Each row has a trend line of its increment, whose mouse-only
tooltip lists every year (a tap opens the row, which has the same values): all lines share
the county's years but not a height scale, and the note under the table says so.
Above 800px each row also echoes the opening chart: the shared-scale diverging
balance bar (sqrt scale so ±$60K stays visible beside a −$5.2M outlier).

"Download as a spreadsheet" under the table saves every district in the county,
open and closed, whatever the filter shows (`countyCsv`). It is built in the browser
from the same JSON; blank cells mean nothing on record, never zero.

`public/og.png`, the share image, is the real Skyline, drawn by `node
build_og.mjs` (Windows with Edge). It names its report year and is not redrawn
by the cron: run it by hand once a new report year is in.

Inside a story only the host page can scroll, so `src/embed.js` posts a
district's position with the frame height and the README's embed code scrolls to
it. It also hides the frame's own scrollbar, whose 15px rewrap threw positions
off by hundreds of pixels; keep that.

Verdict vocabulary (neutral by design — it repeats each municipality's own
filed arithmetic, `sec4Surplus`): **Ahead** (surplus ≥ 0), **Short**
(surplus < 0), **Closing** (final wind-down filing: Section 4 all zero),
**Closed** (no longer in the index). Never editorialize beyond the filings.

## Data sources

**A. TID value certifications (Excel, statewide, one file per year, 2019+)**
`https://www.revenue.wi.gov/SLFReportstif/{year}tifcomun.xlsx`
Columns: County, CoMun, TVC, Municipality, TID, Base Yr, Current Value,
Base Value, Increment. Code cells arrive Excel-armored as `="37291"` — strip.
Header row located by scanning for `County` in column A. Parallel files exist
per school district (`tifsch`) and special district (`tifspl`), both used by
source C, and tech college (`tifvtc`), not ingested.

**B. PE-300 TID Annual Reports (DOR Vault public REST API, 2018+)**
- Index: `GET https://ww2.revenue.wi.gov/VaultPublic/rest/tidar/comun/comuninformationget/{year}`
- Report: `GET https://ww2.revenue.wi.gov/VaultPublic/rest/core/submission?subId=TIDAR-{year}-{auth}-{tidnum}-{tidacct}&system=tidar`

Undocumented but public — it is exactly what the DOR "TID Annual Report" page
(`ww2.revenue.wi.gov/VaultPublic/publish/tidar/report.html`) calls from the
browser. Filings for report year N post March–July of year N+1.

**C. Tax Increment Worksheets, Form PC-202 (PDF, statewide, levy years 2023+)**
`https://www.revenue.wi.gov/SLFReportscotvc/TIW-{year}.pdf`, posted each June
for the prior levy year; one worksheet per municipality with a positive
increment. Rows per overlying jurisdiction, columns A–F: apportioned levy,
value less TID increment, rate, value with increment, total levy, tax
increment. `{year}tifsch.xlsx` / `{year}tifspl.xlsx` (source A's folder) give
each TID's increment by school / special district. All in `jurisdictions.py`,
which fetches each levy year with a filing (3 requests per year).

## Data gotchas (all learned from live filings — do not "simplify" away)

- **Sparse serialization:** the Vault only serializes form boxes the filer
  touched. Absent amount key = untouched box = 0. Blank string = 0. Anything
  else unparseable raises.
- **Form vintages:** older filings lack the `formatted*` date keys. Plain
  `createdDate` / `terminatedDate` (MM-DD-YYYY) exist in every vintage — use
  those. `"N/A"` is DOR's null.
- **Cross-county municipalities:** the certification file splits a TID's value
  by county portion; the PE-300 files once, under one co-muni code that may
  sit in a neighboring county. Abbotsford TID 5 files under Clark (10201),
  Marshfield TID 14 under Wood (71251 — note the muni suffix even changes,
  250→251, so never derive codes). DOR assigns a **different auth code per
  county portion** (Abbotsford: 0269 Clark, 1018 Marathon), so auth cannot
  identify a municipality across counties. Orphan resolution: municipality
  name + type + TID number against the statewide index, raising unless the
  match is a single `auth`. Spanning detection: the same (municipality, type,
  TID, base year) certified under 2+ counties. District identity keeps the
  county's own co-muni code; `values` are **that county's portion only** (that is
  the editorial question); `financials` are whole-district. Flags:
  `crossCounty`, `filesUnderCounty`. Currently 6 flagged: Unity 1,
  Abbotsford 5 & 6, Colby 2 & 4, Marshfield 14.
- **TVC vocabulary drift:** the certification file's municipality-type column
  reads `CITY OF` in older vintages and `CITY` in newer ones. First-token
  normalization (`split()[0]`) decodes both.
- **`surplus` is DOR's own solvency math:** `sec4Surplus` equals
  `futureProjectRevenue + endingBalance − futureProjectCosts` in the filings.
  The scorecard's underwater/ahead verdict uses the municipality's own
  arithmetic.
- Districts terminated before 2019 have report history but no value rows
  (e.g., 37106-001).
- A district is `terminated` when it stops appearing in the index; its final
  filing may report all-zero Section 4 (wind-down).
- `terminatedDate` is the *scheduled* statutory termination, not the actual
  dissolution date. 37106-001 (Brokaw) left the index before 2019 yet files
  2030-09-29, so the widget's "closed {year}" can post-date the real closure.
- **Unopened index years are inconsistent:** the year after the latest open
  one answers `{"result": "Error"}`; years further out answer
  `{"result": "Ok"}` with **no `subject` key at all**. "Open" therefore means
  `Ok` *and* a non-empty `comunlist` — never index `body["subject"]` blindly.
- **`www.revenue.wi.gov` blocks GitHub runners for hours:** connections from
  Actions time out (2026-07-05, -09-05, -09-07) while the same requests
  succeed instantly from a home connection; `ww2.revenue.wi.gov` (Vault) has
  never failed. On 2026-09-07 the block outlasted a 47-minute run — three
  attempts, each through five backoff retries — so **in-run retrying does not
  fix this**; recovery comes from a later run, which is why the gate retries
  daily while a failure issue is open. If a run ever fails on a *stale* file
  (a 200 with unexpected contents) rather than a connect timeout, that is a
  different problem — read the traceback, don't assume the block.

- **Levy year + 1 = report year:** the 2024 levy is collected and reported in
  2025, so report year N splits on certification and worksheet year N − 1.
- **Filed taxes and worksheet taxes can differ.** Jurisdiction amounts are the
  worksheet's *shares* applied to the filed `taxIncrement`, so they sum to it by
  construction; the sum check cannot catch a bad rate. What does: each
  worksheet's own arithmetic, and `check_ties` (worksheet value = DOR-certified
  value, raises if off by more than $101). `worksheetIncrement` keeps the unscaled
  figure. 57 of 77 filings agree within $2; the largest gap is Athens TID 1
  (filed $189,754, worksheet $136,534 in 2025), unexplained. Edgar's three TIDs
  sum to its 2025 worksheet total; the village divided it differently.
- **A district whose land changes municipality gets renumbered.** Rib Mountain
  37068-001A became 37168-001 after 2023, and Lisbon (Waukesha) 67010-001A
  became 67149-001 after 2022: same creation date, one continuous fund balance.
  The same happened in Greenville (after 2020), the Town of Madison's TID 2O (to
  Fitchburg, after 2022) and the Town of Oconomowoc (to Lac La Belle, after 2025).
  `RENUMBERED` in `jurisdictions.py` joins each pair into one district under the
  current id. Unlisted, the old id would wrongly show as Closed, so
  `validate_data.py` stops when a closed district's base value starts under another
  id the next year. Links to an old id open nothing.
- **Certification-by-jurisdiction files:** names are cut at 40 characters;
  `Net Adjustment`, when present, replaces the increment (a split TID with one
  piece negative); 2023's header says `TID #` where later ones say `TID`.
- **Worksheet ties hold statewide with three exceptions**, named in `UNTIED`:
  Mukwonago in Walworth (64153, levies 2023 and 2024) and Paddock Lake (30171,
  levy 2024). Their taxes are not split; any other mismatch stops the run.
  Certified values are rounded to $100, hence the $101 tolerance.
- **Some filings report taxes for a levy with no positive certified increment**
  (10 through report year 2025, usually a new district's first). Not split, and
  listed in `unsplit`. A district certified at nothing at all, though created
  before the levy year, still raises: that is what a renumbering looks like.
- **The index does not show amendments.** Its filed date stays at the original
  filing's. Of the 10,697 filings for 2018-2025, 394 were amended later than
  their index date (3 in Marathon), none of them after December 31 of the year
  they were due. So the first run of January re-requests the report year just
  closed, once (about 1,400 requests, 25 minutes; `is_current` in `filings.py`).
  Until then, an amendment made after a filing was stored is not seen. To
  re-request one sooner, delete its line from `data/filings/{year}.json`.
- **Filed figures can be plain mistakes, and are shown as filed.** Fontana
  (64126-001) reported $205,319,700 in 2024 taxes against a $1.7M worksheet,
  Oconto Falls (42266-003) $305,500 (its certified increment), and Ripon and
  Lannon more than their whole increment in 2022. They feed "collected since
  2018"; check a county's largest numbers before quoting them.
- **56 districts, all new in 2026, have no filing yet.** They count as active
  but not in the base for "short". Iron's only active district is one of them;
  Marquette has no active district.

- **No map, on purpose (decided 2026-12-31).** The only usable TID boundaries in
  the county are Wausau's six active districts
  (`gis.ci.wausau.wi.us/server/rest/services/DevelopmentDistrict/MapServer/1`),
  and none of the nine Short districts is in Wausau. Weston has only a 2018 copy
  with two TID 1 outlines; no countywide layer was found.

## Filing store: data/filings/{report year}.json

Every PE-300 ever fetched, one per line: dates and nonzero dollar boxes only.
DOR's responses also carry preparers' names, emails and IP addresses; never
commit those. The fetcher requests only what is missing, at one request per
second, saves every 100, and resumes where it stopped.

## Contract: public/data/agreements.json (entered by hand)

Development agreements, from reporting only: never invent or infer an entry.
`{}` until there is one. Keyed by district id, each a list because a district
can have several agreements. The widget shows "The deal" (`src/Deal.jsx`) only
where an entry exists, and links every term to `sourceUrl`.

```
{ "<district id>": [{
    developer, agreementDate,
    publicCommitment: {amount, type},
    guarantees: {minAssessedValue, jobs, completionDate},
    shortfallClause,
    enforcementActions: [{date, action, sourceUrl}],
    sourceUrl, recordsRequest }] }
```

Every key is required. `null` = not established yet (row left out); `"none"` =
the document was read and has no such term ("None in the agreement"; not for
developer or agreementDate). Dates are YYYY-MM-DD, amounts whole dollars, links
https. Terms without a `sourceUrl` are rejected. `recordsRequest` is `not filed |
filed | partly fulfilled | fulfilled | denied`. `validate_data.py` checks all of
it, and `deploy.yml` runs that before every build. The file is public: an entry
shows readers that a records request exists.

## Contract: public/data/index.json

```
{ generated, valueYear, reportYears: [min,max],
  statewide: {activeCount, reportedCount, shortCount, zeroRevenueCount,
              increment, taxCollected, taxYear},
  counties: [{county, slug, ...the same totals}] }
```

`zeroRevenueCount` is the Short districts that filed $0 in projected revenue.
`taxYear` is null where no active district has filed. A cross-county district
is listed in every county it crosses, with that county's portion of its value,
and counts once in `statewide`.

## Contract: public/data/counties/<slug>.json

`unsplit` lists filings whose taxes could not be divided by jurisdiction, and
the widget shows the reason. Values start in 2019 for Marathon and 2020
elsewhere (`values_2019.json` holds only Marathon).

```
{
  generated, county, valueYears: [min,max], reportYears: [min,max],
  unsplit: [{id, year, reason}],
  districts: [{
    id ("<coMuniCode>-<tidNumber>"), coMuniCode, municipality, muniType,
    tidNumber, tidType, tidTypeDesc, crossCounty, filesUnderCounty,
    createdDate, terminationDate, status ("active"|"terminated"),
    lastReportYear,
    values:     [{year, baseYear, currentValue, baseValue, increment}],
    financials: [{year, beginningBalance, capitalExpenditures, adminCosts,
                  debtPrincipal, debtInterest, totalExpenditures,
                  taxIncrement, debtProceeds, totalRevenue,
                  futureProjectCosts, futureProjectRevenue,
                  endingBalance, surplus,
                  worksheetIncrement, jurisdictions: [{kind, name, amount}]}]
  }]
}
```

`jurisdictions` splits that year's `taxIncrement`; amounts are whole dollars
and sum to it exactly. `kind` is `county | municipal | school | technical |
special`; `name` is DOR's own spelling; jurisdictions levying nothing are
omitted. For cross-county districts it covers every county portion, like the
rest of `financials`. Both it and `worksheetIncrement` are `null` before report
year 2024 and where no taxes were reported.

`taxIncrement` is actual dollars collected on the increment that year — the
amount diverted from general distribution to schools/county/NTC. No mill-rate
math required.

## Principles

One correct path, no fallbacks. Fail fast and loud — any unexpected shape from
DOR kills the run rather than writing suspect data. Surgical changes only.
Raw facts in JSON; derived metrics belong in the widget.

## Environment

Windows/PowerShell 5.1 locally (`;` not `&&`), Python 3.14, deps:
`requests`, `openpyxl`, `pymupdf`. A refresh is 23
requests (measured 2026-12-31) plus any new filings (some 1,400 each spring, and the same again for
the January re-check), at one per second. The
full pull from an empty `data/filings/` is 10,700 requests and three hours.
