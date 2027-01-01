// Pure derivations over the raw contract in public/data/counties/*.json.
// Raw facts live in the JSON; everything the UI displays derives here.

// DOR writes counties in capitals: "FOND DU LAC", "ST CROIX".
export function countyName(county) {
  return titleCase(county).replace(" Du ", " du ").replace(/^St /, "St. ");
}

export const VERDICTS = {
  ahead: { label: "Ahead", blurb: "Filed projection covers remaining costs" },
  short: { label: "Short", blurb: "Filed projection does not cover remaining costs" },
  closing: { label: "Closing", blurb: "Final wind-down filing on record" },
  closed: { label: "Closed", blurb: "District terminated; value returned to the tax rolls" },
};

const last = (arr) => (arr.length ? arr[arr.length - 1] : null);

export function snapshot(district) {
  const fin = last(district.financials);
  const val = last(district.values);

  let verdict;
  if (!fin) {
    verdict = null; // created since the last filing season: nothing to judge yet
  } else if (district.status === "terminated") {
    verdict = "closed";
  } else if (
    fin.futureProjectCosts === 0 &&
    fin.futureProjectRevenue === 0 &&
    fin.surplus === 0
  ) {
    verdict = "closing";
  } else {
    verdict = fin.surplus < 0 ? "short" : "ahead";
  }

  const termYear = district.terminationDate
    ? Number(district.terminationDate.slice(0, 4))
    : null;

  // Sums cover the report window only (2018+); older districts collected
  // plenty before the data begins, so display labels say "since {year}".
  const cumTaxes = district.financials.reduce((s, f) => s + f.taxIncrement, 0);

  return {
    ...district,
    fin,
    val,
    verdict,
    increment: val ? val.increment : null,
    taxIncrement: fin ? fin.taxIncrement : null,
    outlook: verdict === "ahead" || verdict === "short" ? fin.surplus : null,
    // Short with nothing in the projected-revenue box. DOR's data can't say
    // whether the filer meant zero or left it blank.
    zeroRevenue: verdict === "short" && fin.futureProjectRevenue === 0,
    cumTaxes,
    firstFinYear: fin ? district.financials[0].year : null,
    growth: val && val.baseValue > 0 ? val.currentValue / val.baseValue : null,
    termYear,
    // Filings carry the *scheduled* statutory termination; a terminated
    // district whose filed date sits beyond its final report never recorded
    // an actual closing date, so the scheduled year would be misleading.
    staleTermDate:
      district.status === "terminated" &&
      termYear !== null &&
      termYear > district.lastReportYear + 1,
  };
}

// The opening chart year by year. A past year holds the districts that were open
// after that year's reports, judged by those reports, with the value certified
// the next year (as today's 2025 reports sit beside 2026 values). The last
// frame is today's chart. Starts at the first year with certified values.
export function timeline(snapshots) {
  const today = snapshots.filter((s) => s.status === "active" && s.fin);
  const latest = Math.max(...today.map((s) => s.fin.year));
  const firstValued = Math.min(...snapshots.flatMap((s) => s.values.map((v) => v.year)));
  const frames = [];
  for (let year = firstValued - 1; year < latest; year++) {
    const open = snapshots
      .filter((s) =>
        s.financials.some((f) => f.year === year) &&
        !(s.status === "terminated" && s.lastReportYear <= year))
      .map((s) => snapshot({
        ...s,
        status: "active",
        financials: s.financials.filter((f) => f.year <= year),
        values: s.values.filter((v) => v.year <= year + 1),
      }));
    if (open.length) frames.push({ year, snaps: open });
  }
  return [...frames, { year: latest, snaps: today }];
}

export function toplines(snapshots, latestValueYear) {
  const active = snapshots.filter((s) => s.status === "active");
  const reported = active.filter((s) => s.fin);
  return {
    year: latestValueYear,
    activeCount: active.length,
    reportedCount: reported.length,
    lockedIncrement: active.reduce(
      (sum, s) => sum + (s.val && s.val.year === latestValueYear ? s.val.increment : 0),
      0
    ),
    taxCollected: reported.reduce((sum, s) => sum + s.fin.taxIncrement, 0),
    // Values are certified each fall; the filings that report taxes arrive the
    // next year. From fall to summer the latest tax year trails the value year.
    // Null where no active district has filed yet.
    taxYear: reported.length ? Math.max(...reported.map((s) => s.fin.year)) : null,
    // All districts, including since-closed ones — those taxes were still
    // diverted while they were open.
    cumTaxCollected: snapshots.reduce((sum, s) => sum + s.cumTaxes, 0),
    shortCount: active.filter((s) => s.verdict === "short").length,
  };
}

export function multiple(n) {
  if (n === null || n === undefined) return "—";
  return `${n >= 100 ? Math.round(n).toLocaleString("en-US") : n.toFixed(1)}×`;
}

const JURISDICTION_ORDER = ["school", "municipal", "county", "technical", "special"];

// DOR's names are upper case and abbreviated ("SCH D OF WAUSAU", "NORTH
// CENTRAL TECHNICAL COLLEGE WAUS"); this spells them out for readers.
const capInner = (name) => name.replace(/[-(][a-z]/g, (m) => m.toUpperCase());
function jurisdictionLabel({ kind, name }, muniType) {
  switch (kind) {
    case "school":
      return `${capInner(titleCase(name.replace(/^(UHS|SCH) D OF /, "").replace(/ \([^)]*\)/, "").replace(/ U HIGH$/, " UNION HIGH"))).replace(/^D C /, "D.C. ")} School District`;
    case "municipal":
      return `${titleCase(muniType)} of ${titleCase(name)}`;
    case "county":
      return `${countyName(name)} County`;
    case "technical":
      return capInner(titleCase(name.replace(/ [A-Z]{4}$/, "")));
    default:
      return capInner(titleCase(name));
  }
}

// The latest filing that can be split by jurisdiction, or null: worksheets
// begin with the 2023 levy, reported in 2024.
export function jurisdictionSplit(district) {
  const fin = last(district.financials.filter((f) => f.jurisdictions));
  if (!fin) return null;
  return {
    year: fin.year,
    total: fin.taxIncrement,
    worksheetIncrement: fin.worksheetIncrement,
    parts: fin.jurisdictions
      .map((j) => ({ ...j, label: jurisdictionLabel(j, district.muniType) }))
      .sort((a, b) =>
        JURISDICTION_ORDER.indexOf(a.kind) - JURISDICTION_ORDER.indexOf(b.kind) ||
        b.amount - a.amount),
  };
}

// A county's latest taxes by kind of jurisdiction, over the same districts as
// toplines' taxCollected, so the parts sum to it. Each part lists the
// governments in it, largest first; taxes that can't be split list their
// districts instead. Null when nothing can be split.
export function countySplit(snapshots) {
  const taxed = snapshots.filter((s) => s.status === "active" && s.fin?.taxIncrement);
  const byKind = {};
  const add = (kind, label, amount) => {
    byKind[kind] ??= {};
    byKind[kind][label] = (byKind[kind][label] ?? 0) + amount;
  };
  for (const { fin, municipality, muniType, tidNumber } of taxed) {
    if (fin.jurisdictions) {
      for (const j of fin.jurisdictions) add(j.kind, jurisdictionLabel(j, muniType), j.amount);
    } else {
      add("undivided", `${titleCase(municipality)} TID ${tidNumber.replace(/^0+/, "")}`, fin.taxIncrement);
    }
  }
  const kinds = JURISDICTION_ORDER.filter((kind) => byKind[kind]);
  if (!kinds.length) return null;
  if (byKind.undivided) kinds.push("undivided");
  return {
    year: Math.max(...taxed.map((s) => s.fin.year)),
    total: taxed.reduce((sum, s) => sum + s.fin.taxIncrement, 0),
    crossCounty: taxed.filter((s) => s.crossCounty).length,
    parts: kinds.map((kind) => {
      const members = Object.entries(byKind[kind])
        .map(([label, amount]) => ({ label, amount }))
        .sort((a, b) => b.amount - a.amount);
      return { kind, amount: members.reduce((sum, m) => sum + m.amount, 0), members };
    }),
  };
}

// key extracts the sort value; desc is the default direction. Rows whose
// key is null (no value rows, no outlook) always sort last, in either
// direction — see sortSnapshots.
export const SORTS = {
  increment: { key: (s) => s.increment, desc: true },
  taxIncrement: { key: (s) => s.taxIncrement, desc: true },
  outlook: { key: (s) => s.outlook, desc: false },
  term: { key: (s) => s.termYear, desc: false },
  district: { key: (s) => `${s.municipality} ${s.tidNumber}`, desc: false },
};

export function sortSnapshots(pool, sortKey, flip) {
  const { key, desc } = SORTS[sortKey];
  const dir = (desc ? -1 : 1) * flip;
  return [...pool].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    if (ka == null && kb == null) return 0;
    if (ka == null) return 1;
    if (kb == null) return -1;
    const cmp = typeof ka === "string" ? ka.localeCompare(kb) : ka - kb;
    return cmp * dir;
  });
}

// The table's rows gathered by community, with subtotals of the rows on show.
// Communities go in order of their subtotal where the sort has one, and
// otherwise by whichever of their districts comes first.
export function byCommunity(sorted, sortKey, flip, valueYear) {
  const groups = new Map();
  for (const s of sorted) {
    if (!groups.has(s.coMuniCode)) groups.set(s.coMuniCode, []);
    groups.get(s.coMuniCode).push(s);
  }
  const total = (figs) => (figs.length ? figs.reduce((sum, n) => sum + n, 0) : null);
  const list = [...groups].map(([code, members]) => ({
    code,
    name: `${titleCase(members[0].muniType)} of ${titleCase(members[0].municipality)}`,
    members,
    increment: total(members.filter((s) => s.val?.year === valueYear).map((s) => s.val.increment)),
    taxIncrement: total(members.filter((s) => s.fin).map((s) => s.fin.taxIncrement)),
    shortCount: members.filter((s) => s.verdict === "short").length,
  }));
  return sortKey === "increment" || sortKey === "taxIncrement" ? sortSnapshots(list, sortKey, flip) : list;
}

// The whole county as a CSV, a row per district, in whole dollars as filed.
// A blank cell means nothing is on record, which a zero would hide.
export function countyCsv(snapshots, { county, valueYears, reportYears }) {
  const years = [];
  for (let y = valueYears[0]; y <= valueYears[1]; y++) years.push(y);
  const columns = [
    ["District ID", (s) => s.id],
    ["Community", (s) => titleCase(s.municipality)],
    ["Community type", (s) => titleCase(s.muniType)],
    ["TID", (s) => s.tidNumber.replace(/^0+/, "")],
    ["DOR district type", (s) => s.tidTypeDesc],
    ["Status", (s) => (s.verdict ? VERDICTS[s.verdict].label : "No annual report yet")],
    ["Created", (s) => s.createdDate],
    ["Scheduled end", (s) => s.terminationDate],
    ["Crosses county lines", (s) => (s.crossCounty ? "Yes" : "No")],
    ...years.map((y) => [`${y} increment (${countyName(county)} County)`, (s) => s.values.find((v) => v.year === y)?.increment]),
    ["Latest report year", (s) => s.fin?.year],
    ["Taxes collected that year", (s) => s.fin?.taxIncrement],
    [`Taxes collected since ${reportYears[0]}`, (s) => (s.fin ? s.cumTaxes : null)],
    ["Fund balance", (s) => s.fin?.endingBalance],
    ["Projected remaining revenue", (s) => s.fin?.futureProjectRevenue],
    ["Projected remaining costs", (s) => s.fin?.futureProjectCosts],
    ["Filed outlook", (s) => s.fin?.surplus],
  ];
  const cell = (v) => {
    const text = String(v ?? "");
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const rows = [columns.map(([head]) => head), ...sortSnapshots(snapshots, "district", 1).map((s) => columns.map(([, get]) => get(s)))];
  return rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

export const sortDescends = (sortKey, flip) => SORTS[sortKey].desc === (flip === 1);

// The calendar the table's end-date bars share: first creation to last
// scheduled end, in milliseconds. Null where no district has filed its dates.
const hasLife = (s) => Boolean(s.createdDate && s.terminationDate && !s.staleTermDate);
export function lifeSpan(snapshots) {
  const dated = snapshots.filter(hasLife);
  if (dated.length === 0) return null;
  return [
    Math.min(...dated.map((s) => Date.parse(s.createdDate))),
    Math.max(...dated.map((s) => Date.parse(s.terminationDate))),
  ];
}

// One district's place on that calendar, as percents.
export function lifeBar(snap, [from, to]) {
  if (!hasLife(snap)) return null;
  const at = (ms) => ((Math.min(Math.max(ms, from), to) - from) / (to - from)) * 100;
  const start = at(Date.parse(snap.createdDate)), end = at(Date.parse(snap.terminationDate)), today = at(Date.now());
  return { start, end, today, gone: Math.min(Math.max(today, start), end) };
}

const dollarsFull = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

export function money(n) {
  if (n === null || n === undefined) return "—";
  return dollarsFull.format(n);
}

export const share = (amount, total) => {
  const p = (amount / total) * 100;
  return p < 1 ? "Under 1%" : `${Math.round(p)}%`;
};

export function moneyCompact(n) {
  if (n === null || n === undefined) return "—";
  const abs = Math.abs(n);
  const sign = n < 0 ? "−" : "";
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${sign}$${Math.round(abs / 1e3)}K`;
  return `${sign}$${abs}`;
}

// Extent of an outline in wisconsin.json, whose paths are absolute points only.
export function extent(path) {
  const n = path.match(/\d+/g).map(Number);
  const xs = n.filter((_, i) => i % 2 === 0), ys = n.filter((_, i) => i % 2);
  const x = Math.min(...xs), y = Math.min(...ys);
  const w = Math.max(...xs) - x, h = Math.max(...ys) - y;
  return { w, h, cx: x + w / 2, cy: y + h / 2 };
}

export function titleCase(s) {
  return s
    .toLowerCase()
    .split(" ")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

// The statewide table: one row per county from data/index.json. Shares are of
// districts that have filed a report; a county with no figure to sort by comes
// last in either direction.
const COUNTY_SORTS = {
  increment: (c) => c.increment,
  tax: (c) => (c.taxYear ? c.taxCollected : null),
  count: (c) => (c.reportedCount ? c.shortCount : null),
  share: (c) => (c.reportedCount ? c.shortCount / c.reportedCount : null),
};

// dir 1 is a column's natural order: names from A, figures from the largest.
export function rankCounties(counties, sortKey, dir) {
  const byName = (a, b) => a.county.localeCompare(b.county);
  if (sortKey === "county") return [...counties].sort((a, b) => dir * byName(a, b));
  const key = COUNTY_SORTS[sortKey];
  return [...counties].sort((a, b) =>
    (key(a) === null) - (key(b) === null) ||
    dir * (key(b) - key(a)) ||
    dir * (b.shortCount - a.shortCount) ||
    byName(a, b));
}

export function shortHeadline(short, total, past) {
  const one = short === 1 || total === 1;
  const verb = past ? (one ? "was" : "were") : one ? "is" : "are";
  return `${short} of ${total} ${total === 1 ? "district" : "districts"} ${verb} projected short`;
}

export function shortCaution(zeroRevenue, short) {
  const who = zeroRevenue < short ? `${zeroRevenue} of the ${short}`
    : short === 1 ? "It" : short === 2 ? "Both" : `All ${short}`;
  return `${who} filed $0 in projected revenue.`;
}

// "2026-12-31..." as AP style writes it: Dec. 31, 2026.
const AP_MONTHS = ["Jan.", "Feb.", "March", "April", "May", "June", "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec."];
export function apDate(stamp) {
  const [year, month, day] = stamp.slice(0, 10).split("-").map(Number);
  return `${AP_MONTHS[month - 1]} ${day}, ${year}`;
}

export function percent(part, whole) {
  return whole ? `${Math.round((part / whole) * 100)}%` : "—";
}
