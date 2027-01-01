import { useEffect, useMemo, useRef, useState } from "react";
import District from "./District.jsx";
import { bringIntoView } from "./embed.js";
import Outlook from "./Outlook.jsx";
import Statewide from "./Statewide.jsx";
import TaxBand from "./TaxBand.jsx";
import badge from "./wpr-badge.png";
import { apDate, byCommunity, countyCsv, countyName, countySplit, lifeSpan, moneyCompact, snapshot, sortDescends, sortSnapshots, toplines } from "./scorecard.js";

// Deep link for reporters: ?district=<id> expands that drilldown on load.
// Read-only — expand/collapse never writes back to the URL.
const params = new URLSearchParams(window.location.search);
const deepLinkId = params.get("district");

// ?county=<name> picks the county; the published embed passes nothing and gets
// Marathon. ?county=statewide ranks them all.
const DEFAULT_COUNTY = "marathon";
const STATEWIDE = "statewide";
const slugify = (name) => name.trim().toLowerCase().replace(/\./g, "").replace(/[\s-]+/g, "-");
const requestedCounty = slugify(params.get("county") ?? DEFAULT_COUNTY);

const dataUrl = (path) => `${import.meta.env.BASE_URL}data/${path}`;
async function fetchJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`data fetch failed: ${r.status}`);
  return r.json();
}

const fetchCounty = async (slug) => {
  const [county, deals] = await Promise.all([
    fetchJson(dataUrl(`counties/${slug}.json`)),
    fetchJson(dataUrl("agreements.json")),
  ]);
  return { slug, county, deals };
};

// How long a county takes to fill the map; the transition is in styles.css.
const ZOOM_MS = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 800;

// Phones have no headings to sort by, so they get these in a menu.
const SORT_LABELS = {
  increment: "Largest increment",
  taxIncrement: "Most taxes collected",
  outlook: "Furthest short",
  term: "Ending soonest",
  district: "Name",
};

const FILTERS = {
  active: { label: "All", keeps: (s) => s.status === "active" },
  short: { label: "Short", keeps: (s) => s.verdict === "short" },
  ahead: { label: "Ahead", keeps: (s) => s.verdict === "ahead" },
  closing: { label: "Closing", keeps: (s) => s.verdict === "closing" },
  closed: { label: "Closed", keeps: (s) => s.status === "terminated" },
};

function download(name, csv) {
  // The mark at the front is how Excel knows the file is UTF-8.
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// A community's name over its districts, with subtotals where it has several.
// Closed districts' last values are from different years, so those get none.
function Community({ group, subtotals, taxYear, showShort }) {
  const n = group.members.length;
  return (
    <div className="community">
      <div className="community__name">
        <h3>{group.name}</h3>
        <span className="community__count">{n} {n === 1 ? "district" : "districts"}</span>
      </div>
      {subtotals && n > 1 && (
        <>
          <div className="cell cell--num community__inc">
            <span className="cell__label">Increment</span>
            <span className="cell__fig cell__fig--lead">{moneyCompact(group.increment)}</span>
          </div>
          <div className="cell cell--num community__tax">
            <span className="cell__label">{taxYear ? `${taxYear} taxes` : "Taxes"}</span>
            <span className="cell__fig">{moneyCompact(group.taxIncrement)}</span>
          </div>
          {showShort && group.shortCount > 0 && (
            <span className="community__short">{group.shortCount} short</span>
          )}
        </>
      )}
    </div>
  );
}

export default function App() {
  const [index, setIndex] = useState(null);
  const [selected, setSelected] = useState(requestedCounty);
  // Readers who came through the state map get a way back to it.
  const [seenMap, setSeenMap] = useState(requestedCounty === STATEWIDE);
  const [loaded, setLoaded] = useState(null);
  const data = loaded?.slug === selected ? loaded.county : null;
  // Where the map left a county's outline, for its chart to pick up from, and
  // the county the map should pull back from.
  const [arrival, setArrival] = useState(null);
  const [leaving, setLeaving] = useState(null);
  const [error, setError] = useState(null);
  const [sort, setSort] = useState("increment");
  const [sortDir, setSortDir] = useState(1);
  const [filter, setFilter] = useState("active");
  const [query, setQuery] = useState("");
  const [grouped, setGrouped] = useState(false);
  // The district to open and bring into view: a deep link's, then whichever one
  // the reader picks in the chart.
  const [request, setRequest] = useState(deepLinkId ? { id: deepLinkId } : null);

  // A deep link to a terminated district would otherwise land on nothing.
  useEffect(() => {
    if (!data || !request) return;
    const target = data.districts.find((d) => d.id === request.id);
    if (target && target.status === "terminated") setFilter("closed");
  }, [data]);

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let stale = false;
    setError(null);
    (async () => {
      const list = index ?? (await fetchJson(dataUrl("index.json")));
      if (stale) return;
      setIndex(list);
      if (selected === STATEWIDE || loaded?.slug === selected) return;
      if (!list.counties.some((c) => c.slug === selected)) {
        throw new Error(`no county named “${selected}”`);
      }
      const county = await fetchCounty(selected);
      if (!stale) setLoaded(county);
    })().catch((e) => !stale && setError(e.message));
    return () => { stale = true; };
  }, [attempt, selected]);

  // Keep the address shareable; a district link belongs to the county it came
  // with, so it goes when the reader picks another.
  const opening = useRef(null);
  const selectCounty = (slug) => {
    opening.current = null;
    setArrival(null);
    setLeaving(slug === STATEWIDE ? selected : null);
    const query = slug === DEFAULT_COUNTY ? "" : `?county=${slug}`;
    window.history.replaceState(null, "", window.location.pathname + query);
    setQuery("");
    setFilter("active");
    setRequest(null);
    if (slug === STATEWIDE) setSeenMap(true);
    setSelected(slug);
  };

  // From the table, far down the page: the county should open at its top.
  const page = useRef(null);
  const toTop = useRef(false);
  const openFromTable = (slug) => {
    selectCounty(slug);
    toTop.current = true;
  };
  useEffect(() => {
    if (!data || !toTop.current) return;
    toTop.current = false;
    bringIntoView(page.current);
  }, [data]);

  // From the map: the county fills it while its data loads, and the page turns
  // once both are done, unless the reader has picked something else meanwhile.
  const openFromMap = async (shape, findSpot) => {
    opening.current = shape.slug;
    const [county] = await Promise.all([
      fetchCounty(shape.slug).catch(() => null), // selecting it retries and reports
      new Promise((done) => setTimeout(done, ZOOM_MS)),
    ]);
    if (opening.current !== shape.slug) return;
    const spot = findSpot(); // before the map goes
    selectCounty(shape.slug);
    if (!county) return;
    setLoaded(county);
    setArrival({ shape, ...spot });
  };

  const snaps = useMemo(
    () => (data ? data.districts.map(snapshot) : []),
    [data]
  );

  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q) {
      // A query ending in a digit must end at a digit boundary, so "tid 1"
      // doesn't also match TIDs 10–12; prefixes like "waus" still match.
      const re = new RegExp(
        q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + (/\d$/.test(q) ? "(?!\\d)" : "")
      );
      return snaps.filter((s) =>
        re.test(`${s.municipality} tid ${s.tidNumber.replace(/^0+/, "")}`.toLowerCase())
      );
    }
    return snaps;
  }, [snaps, query]);
  const shown = useMemo(
    () => sortSnapshots(found.filter(FILTERS[filter].keeps), sort, sortDir),
    [found, filter, sort, sortDir]
  );

  const picker = index && (
    <label className="picker">
      <span className="picker__label">County</span>
      <select
        value={error ? "" : selected}
        onChange={(e) => selectCounty(e.target.value)}
      >
        {error && <option value="" disabled>Choose a county</option>}
        <option value={STATEWIDE}>All counties</option>
        {index.counties.map((c) => (
          <option key={c.slug} value={c.slug}>{countyName(c.county)}</option>
        ))}
      </select>
    </label>
  );

  if (error) {
    return (
      <main className="wrap">
        {picker}
        <p className="loadstate">
          Couldn't load district data ({error}).{" "}
          <button className="retry" onClick={() => setAttempt(attempt + 1)}>
            Try again
          </button>
        </p>
      </main>
    );
  }
  const statewide = selected === STATEWIDE;
  if (!index || (!statewide && !data)) {
    return (
      <main className="wrap">
        <p className="loadstate">Loading district data…</p>
      </main>
    );
  }

  const place = statewide ? "Wisconsin" : `${countyName(data.county)} County`;
  const masthead = (
    <header className="masthead">
      <div className="masthead__flag">
        <a href="https://wausaupilotandreview.com/" target="_top">
          <img src={badge} alt="Wausau Pilot & Review home page" width="192" height="192" />
        </a>
        <div>
          <p className="masthead__eyebrow">Wausau Pilot &amp; Review · Civic Data</p>
          <h1>The TIF Scorecard</h1>
        </div>
      </div>
      <p className="masthead__dek">
        When {/^[AEIO]/.test(place) ? "an" : "a"} {place} community creates a tax increment district, new
        property value inside it — the <em>increment</em> — pays for the
        district's projects instead of funding schools, the county and the
        technical college. Each district's own annual filings say whether
        that bet is paying off.
      </p>
      <div className="masthead__nav">
        {picker}
        {seenMap && !statewide && (
          <button className="returnbtn" onClick={() => selectCounty(STATEWIDE)}>
            ← Return to state map
          </button>
        )}
      </div>
    </header>
  );

  if (statewide) {
    return (
      <main className="wrap">
        {masthead}
        <Statewide index={index} leaving={leaving} onSelect={openFromTable} onOpen={openFromMap} />
        <footer className="method">
          <h2>About this data</h2>
          <p>
            Values come from Wisconsin Department of Revenue TID certifications;
            finances come from each municipality's annual report (Form PE-300)
            filed with DOR. "Short" repeats the municipality's own filed
            arithmetic: projected remaining revenue plus fund balance falls
            below remaining project costs. Shares are of active districts that
            have filed a report. A district that spans county lines counts in
            each of its counties, with that county's portion of its value, and
            once in the statewide totals. Updated {apDate(index.generated)}.
          </p>
        </footer>
      </main>
    );
  }

  const countyQuery = selected === DEFAULT_COUNTY ? "" : `county=${selected}&`;
  const split = countySplit(snaps);
  const top = toplines(snaps, data.valueYears[1]);
  const maxAbsOutlook = Math.max(
    ...snaps.map((s) => Math.abs(s.outlook ?? 0)),
    1
  );
  const life = lifeSpan(snaps.filter((s) => (s.status === "terminated") === (filter === "closed")));
  const severalCommunities = new Set(snaps.map((s) => s.coMuniCode)).size > 1;
  const row = (snap) => (
    <District
      key={snap.id}
      snap={snap}
      county={{ name: data.county, query: countyQuery, unsplit: data.unsplit, valueYears: data.valueYears }}
      agreements={loaded.deals[snap.id]}
      maxAbsOutlook={maxAbsOutlook}
      life={life}
      taxYear={top.taxYear}
      request={request?.id === snap.id ? request : null}
    />
  );
  const filters = Object.entries(FILTERS).filter(([, f]) => snaps.some(f.keeps));
  const heading = (key, label, className) => (
    <button
      className={`board__sort ${className ?? ""}`}
      aria-pressed={sort === key}
      onClick={() => {
        setSortDir(sort === key ? -sortDir : 1);
        setSort(key);
      }}
    >
      {label}
      {sort === key && <span className="board__arrow" aria-hidden="true">{sortDescends(key, sortDir) ? "↓" : "↑"}</span>}
    </button>
  );

  return (
    <main className="wrap" ref={page}>
      {masthead}

      <Outlook
        snaps={snaps}
        place={place}
        arrival={arrival}
        onSelect={(id) => {
          setQuery(""); // the filter may be hiding it
          // Past years in the chart include districts that have since closed.
          setFilter(snaps.find((s) => s.id === id).status === "terminated" ? "closed" : "active");
          setRequest({ id });
        }}
      />

      <section className="ledger" aria-label="County totals">
        <div className="ledger__item">
          <span className="ledger__fig">{moneyCompact(top.lockedIncrement)}</span>
          <span className="ledger__label">
            of property value locked as increment across {top.activeCount} active {top.activeCount === 1 ? "district" : "districts"} ({top.year})
          </span>
        </div>
        <div className="ledger__item">
          <span className="ledger__fig">{top.taxYear ? moneyCompact(top.taxCollected) : "—"}</span>
          <span className="ledger__label">
            {top.taxYear
              ? `in property taxes those districts collected on increment in ${top.taxYear}`
              : "in property taxes: no active district has filed an annual report"}
          </span>
        </div>
        <div className="ledger__item">
          <span className="ledger__fig">{moneyCompact(top.cumTaxCollected)}</span>
          <span className="ledger__label">
            collected across all districts since {data.reportYears[0]}
          </span>
        </div>
      </section>

      {split && <TaxBand key={selected} split={split} />}

      <div className="controls">
        {filters.length > 1 && (
          <div className="views filters" role="group" aria-label="Show districts">
            {filters.map(([key, f]) => (
              <button key={key} aria-pressed={key === filter}
                onClick={() => { setRequest(null); setFilter(key); }}>
                {f.label} <span className="filters__count">{found.filter(f.keeps).length}</span>
              </button>
            ))}
          </div>
        )}
        <label className="picker controls__sortby">
          <span className="picker__label">Sort</span>
          <select value={sort} onChange={(e) => { setSort(e.target.value); setSortDir(1); }}>
            {Object.entries(SORT_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        {severalCommunities && (
          <button className="switch" role="switch" aria-checked={grouped}
            onClick={() => { setRequest(null); setGrouped(!grouped); }}>
            <span className="switch__track" aria-hidden="true" />
            Group by community
          </button>
        )}
        <input
          type="search"
          className="controls__filter"
          placeholder="Filter by community…"
          aria-label="Filter districts by community"
          value={query}
          onChange={(e) => {
            setRequest(null); // or its row would jump into view on reappearing
            setQuery(e.target.value);
          }}
        />
      </div>

      <section className="board" aria-label="District scorecard">
        {shown.length === 0 && (
          <p className="loadstate">
            {query.trim()
              ? `No ${filter === "active" ? "" : `${FILTERS[filter].label.toLowerCase()} `}districts match “${query.trim()}”.`
              : "No active districts."}
          </p>
        )}
        {shown.length > 0 && (
          <div className="board__head" role="group" aria-label="Sort districts">
            {heading("district", "District")}
            {heading("increment", `Increment, ${data.valueYears[0]}–${data.valueYears[1]}`, "board__span")}
            {heading("taxIncrement", top.taxYear ? `${top.taxYear} taxes` : "Taxes", "board__num")}
            {heading("outlook", "Outlook, as filed", "board__num")}
            <span />
            {heading("term", "Ends")}
          </div>
        )}
        {/* One flat list either way, so open rows stay open when it regroups. */}
        {grouped && severalCommunities
          ? byCommunity(shown, sort, sortDir, top.year).flatMap((g) => [
              <Community key={`community-${g.code}`} group={g} subtotals={filter !== "closed"}
                taxYear={top.taxYear} showShort={filter === "active"} />,
              ...g.members.map(row),
            ])
          : shown.map(row)}
      </section>
      {shown.length > 0 && (
        <p className="board__note">
          Each line shows one district's increment by year, on its own scale.
          {life && " Each bar under the end year runs from a district's creation to its scheduled end, darker for the time already gone. The mark is today."}
          {grouped && severalCommunities && filter !== "closed" && " Community subtotals cover the districts shown."}
        </p>
      )}

      <div className="download">
        <button className="download__btn"
          onClick={() => download(`tif-${selected}-county-${data.valueYears[1]}.csv`, countyCsv(snaps, data))}>
          Download as a spreadsheet
        </button>
        <span>
          {snaps.length === 1 ? "The one district" : `All ${snaps.length} districts`} on record in {place}, open and closed (CSV)
        </span>
      </div>

      <footer className="method">
        <h2>About this data</h2>
        <p>
          Values come from Wisconsin Department of Revenue TID certifications;
          finances come from each municipality's annual report (Form PE-300)
          filed with DOR. "Ahead" and "Short" repeat the municipality's own
          filed arithmetic: projected remaining revenue plus fund balance,
          minus remaining project costs. Districts marked "Closing" have a
          final wind-down filing on record. For municipalities that span
          county lines, value figures are the {place} portion only.
          Taxes by jurisdiction apply the levy rates on each municipality's Tax
          Increment Worksheet (Form PC-202) to the taxes it reported.{" "}
          {top.taxYear && `Report years ${data.reportYears[0]}–${top.taxYear}. `}Updated{" "}
          {apDate(data.generated)}.
        </p>
      </footer>
    </main>
  );
}
