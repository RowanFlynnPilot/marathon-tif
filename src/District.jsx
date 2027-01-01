import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Arithmetic from "./Arithmetic.jsx";
import { VERDICTS, countyName, jurisdictionSplit, lifeBar, money, moneyCompact, multiple, share, titleCase } from "./scorecard.js";
import Deal from "./Deal.jsx";
import { bringIntoView } from "./embed.js";
import annotations from "./annotations.json";

// Shared sqrt scale keeps ±$60K visible next to a −$5.2M outlier.
function balanceWidth(amount, maxAbs) {
  return (Math.sqrt(Math.abs(amount)) / Math.sqrt(maxAbs)) * 50;
}

function BalanceBar({ outlook, maxAbs }) {
  if (outlook === null) return <div className="balance balance--idle" aria-hidden="true" />;
  const width = balanceWidth(outlook, maxAbs);
  const side = outlook < 0 ? "left" : "right";
  return (
    <div className="balance" aria-hidden="true">
      <span
        className={`balance__fill balance__fill--${side}`}
        style={side === "left" ? { right: "50%", width: `${width}%` } : { left: "50%", width: `${width}%` }}
      />
    </div>
  );
}

// Every row's line runs over the county's years, so a newer district starts
// partway along; each has its own height scale, which the board's note says.
// Mouse only: a tap opens the row, whose own chart has the same values.
function TrendLine({ name, values, years }) {
  const [hover, setHover] = useState(null); // {year, above}
  const w = 88, h = 26, pad = 3;
  const figs = values.map((v) => v.increment);
  const max = Math.max(...figs, 0);
  const min = Math.min(...figs, 0);
  const x = (year) => pad + ((year - years[0]) / (years[1] - years[0])) * (w - 2 * pad);
  const y = (v) => h - pad - ((v - min) / (max - min || 1)) * (h - 2 * pad);
  const end = values[values.length - 1];
  const line = values.map((v) => `${x(v.year)},${y(v.increment)}`).join(" ");
  const on = hover && values.find((v) => v.year === hover.year);
  const point = (e) => {
    if (e.pointerType === "touch" || !end) return;
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * w;
    const near = values.reduce((a, b) => (Math.abs(x(b.year) - px) < Math.abs(x(a.year) - px) ? b : a));
    setHover({ year: near.year, above: box.bottom + TREND_TIP_H > window.innerHeight && box.top > TREND_TIP_H });
  };
  return (
    <span className="trend" aria-hidden="true" onPointerMove={point} onPointerLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${w} ${h}`}>
        {end && <polygon points={`${x(values[0].year)},${y(0)} ${line} ${x(end.year)},${y(0)}`} />}
        <line x1={pad} x2={w - pad} y1={y(0)} y2={y(0)} />
        <polyline points={line} />
        {end && <circle cx={x(end.year)} cy={y(end.increment)} r="3" />}
        {on && <circle className="trend__now" cx={x(on.year)} cy={y(on.increment)} r="4.5" />}
      </svg>
      {on && <TrendTip name={name} values={values} on={on} above={hover.above} />}
    </span>
  );
}

const TREND_TIP_H = 330; // with a full run of years

// Every year's increment, with the one pointed at in large type.
function TrendTip({ name, values, on, above }) {
  const max = Math.max(...values.map((v) => Math.abs(v.increment)), 1);
  const before = values[values.indexOf(on) - 1];
  const change = before && on.increment - before.increment;
  return (
    <span className={`charttip ctip ttip ${above ? "ttip--above" : ""}`}>
      <span className="ctip__name">{name}</span>
      <span className="ttip__now">
        <span className="ttip__fig">{moneyCompact(on.increment)}</span>
        <span>increment in {on.year}</span>
      </span>
      <span className="ttip__years">
        {values.map((v) => (
          <span key={v.year} className={`ttip__year ${v === on ? "ttip__year--on" : ""}`}>
            <span>{v.year}</span>
            <i className={v.increment < 0 ? "ttip__neg" : undefined} style={{ width: `${(Math.abs(v.increment) / max) * 100}%` }} />
            <b>{moneyCompact(v.increment)}</b>
          </span>
        ))}
      </span>
      {before && (
        <span className="ttip__change">
          {change === 0 ? "No change" : `${change > 0 ? "Up" : "Down"} ${moneyCompact(Math.abs(change))}`} from {before.year}
        </span>
      )}
    </span>
  );
}

// Charts draw 1:1 with their rendered width (no viewBox stretching), so
// hover math is exact and text stays crisp at every size.
export function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  // Before the first paint, or the plot would blink in a frame late.
  useLayoutEffect(() => {
    setWidth(ref.current.clientWidth);
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

// Both tabs, so switching doesn't move the page.
const CHART_H = 240;

// Thin labels when bands get tight (narrow phones): step 2, anchored so the
// most recent year always keeps its label.
function labelStep(gap) {
  return gap < 38 ? 2 : 1;
}

// Round steps (1, 2 or 5 times a power of ten) for up to five gridlines above zero.
function gridValues(min, max) {
  const rough = (max - min) / 5;
  if (rough === 0) return [0];
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough);
  const ticks = [];
  for (let k = Math.ceil(min / step); k * step <= max; k++) ticks.push(k * step);
  return ticks;
}

const axisMoney = (v) => moneyCompact(v).replace(/\.?0+(?=[MB])/, "");

function Grid({ min, max, x1, x2, y, rule }) {
  return gridValues(min, max).map((v) => (
    <g key={v} className={v === 0 ? "plot__zero" : "plot__grid"}>
      <line x1={x1} x2={x2} y1={rule(v)} y2={rule(v)} />
      <text x={x1 - 10} y={y(v)} dy="0.35em" textAnchor="end">{axisMoney(v)}</text>
    </g>
  ));
}

// The hovered year is always named; neighbors it would crowd step aside.
const shownYears = (n, step, hover) => (i) =>
  i === hover || ((n - 1 - i) % step === 0 && (hover === null || Math.abs(hover - i) >= step));

function IncrementChart({ values }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const narrow = width < 480;
  const h = CHART_H, top = 40, bottom = 30, left = narrow ? 46 : 56, right = narrow ? 78 : 100;
  const n = values.length;
  const figs = values.map((v) => v.increment);
  const max = Math.max(...figs, 0);
  const min = Math.min(...figs, 0);
  const gap = (width - left - right) / (n - 1);
  const x = (i) => left + i * gap;
  const y = (v) => h - bottom - ((v - min) / (max - min || 1)) * (h - top - bottom);
  // Half-pixel positions keep the one-pixel rules sharp.
  const rule = (v) => Math.round(y(v)) + 0.5;
  const line = figs.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  const end = n - 1;
  const peak = figs.indexOf(max);
  const showPeak = moneyCompact(max) !== moneyCompact(figs[end]) && max > 0;
  const yearShown = shownYears(n, labelStep(gap), hover);
  const onMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setHover(Math.max(0, Math.min(end, Math.round((e.clientX - rect.left - left) / gap))));
  };
  return (
    <div ref={ref} className="chartbox" style={{ minHeight: h }}
      onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
      {width > 0 && (
        <svg viewBox={`0 0 ${width} ${h}`} width="100%" className="plot" role="img"
          aria-label={`Increment ${values[0].year} to ${values[end].year}`}>
          <Grid min={min} max={max} x1={left} x2={x(end)} y={y} rule={rule} />
          <g className="incr__series">
            <polygon points={`${x(0)},${y(0)} ${line} ${x(end)},${y(0)}`} />
            <polyline points={line} />
          </g>
          {values.map((v, i) => yearShown(i) && (
            <text key={v.year} x={x(i)} y={h - 8} textAnchor="middle"
              className={hover === i ? "plot__year--on" : undefined}>
              {v.year}
            </text>
          ))}
          {showPeak && (
            <g className="incr__peak" visibility={hover === null ? undefined : "hidden"}>
              <circle cx={x(peak)} cy={y(max)} r="4" />
              <text x={x(peak)} y={y(max) - 12} textAnchor="middle">{moneyCompact(max)}</text>
            </g>
          )}
          <g className="incr__end">
            <circle cx={x(end)} cy={y(figs[end])} r="6" />
            <text x={x(end) + 13} y={y(figs[end])} dy="0.35em">{moneyCompact(figs[end])}</text>
          </g>
          {hover !== null && (
            <g className="incr__hover">
              <line x1={x(hover)} x2={x(hover)} y1={y(figs[hover])} y2={h - bottom} />
              <circle cx={x(hover)} cy={y(figs[hover])} r="6" />
              <text x={Math.max(x(hover), 60)} y={y(figs[hover]) - 15} textAnchor="middle">
                {money(figs[hover])}
              </text>
            </g>
          )}
        </svg>
      )}
    </div>
  );
}

// The figures above the bars are the legend too: the latest year's, or the
// hovered one's.
function FinanceBars({ financials }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const h = CHART_H - 30, top = 12, bottom = 30, left = width < 480 ? 46 : 56;
  const n = financials.length;
  const debt = (f) => f.debtPrincipal + f.debtInterest;
  const max = Math.max(...financials.map((f) => Math.max(f.taxIncrement, debt(f))));
  const band = (width - left) / n;
  const bar = Math.min(band * 0.36, 40);
  const mid = (i) => left + (i + 0.5) * band;
  const y = (v) => h - bottom - (v / (max || 1)) * (h - top - bottom);
  const rule = (v) => Math.round(y(v)) + 0.5;
  const shown = financials[hover ?? n - 1];
  const yearShown = shownYears(n, labelStep(band), hover);
  const onMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setHover(Math.max(0, Math.min(n - 1, Math.floor((e.clientX - rect.left - left) / band))));
  };
  return (
    <>
      <dl className="finkey">
        <div className="finkey__incr">
          <dt>{shown.year} tax increment</dt>
          <dd>{money(shown.taxIncrement)}</dd>
        </div>
        <div className="finkey__debt">
          <dt>{shown.year} debt service</dt>
          <dd>{money(debt(shown))}</dd>
        </div>
      </dl>
      <div ref={ref} className="chartbox" style={{ minHeight: h }}
        onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        {width > 0 && (
          <svg viewBox={`0 0 ${width} ${h}`} width="100%" className="plot" role="img"
            aria-label="Tax increment collected vs. debt service by year">
            <Grid min={0} max={max} x1={left} x2={width} y={y} rule={rule} />
            <g className="finbars">
              {financials.map((f, i) => (
                <g key={f.year} className={hover !== null && hover !== i ? "finbars--dim" : undefined}>
                  <rect className="finbars__incr" x={mid(i) - bar - 1} width={bar}
                    y={y(f.taxIncrement)} height={h - bottom - y(f.taxIncrement)} />
                  <rect className="finbars__debt" x={mid(i) + 1} width={bar}
                    y={y(debt(f))} height={h - bottom - y(debt(f))} />
                </g>
              ))}
            </g>
            {financials.map((f, i) => yearShown(i) && (
              <text key={f.year} x={mid(i)} y={h - 8} textAnchor="middle"
                className={hover === i ? "plot__year--on" : undefined}>
                {f.year}
              </text>
            ))}
          </svg>
        )}
      </div>
    </>
  );
}

function ChartTabs({ snap }) {
  const hasSpark = snap.values.length > 1;
  const [tab, setTab] = useState(hasSpark ? "increment" : "finance");
  const panelId = `charts-${snap.id}`;
  const tabId = `${panelId}-${tab}`;
  return (
    <div className="charts">
      {hasSpark && (
        <div className="charts__tabs" role="tablist" aria-label="District charts">
          <button role="tab" id={`${panelId}-increment`} aria-selected={tab === "increment"}
            aria-controls={panelId}
            className={`tabbtn ${tab === "increment" ? "tabbtn--on" : ""}`}
            onClick={() => setTab("increment")}>
            Increment value
          </button>
          <button role="tab" id={`${panelId}-finance`} aria-selected={tab === "finance"}
            aria-controls={panelId}
            className={`tabbtn ${tab === "finance" ? "tabbtn--on" : ""}`}
            onClick={() => setTab("finance")}>
            Taxes collected vs. debt
          </button>
        </div>
      )}
      {tab === "increment" ? (
        <figure role="tabpanel" id={panelId} aria-labelledby={tabId}>
          <IncrementChart values={snap.values} />
          <figcaption>
            Increment, {snap.values[0].year}–{snap.val.year}: {money(snap.values[0].increment)} → {money(snap.val.increment)}
          </figcaption>
        </figure>
      ) : (
        <figure role={hasSpark ? "tabpanel" : undefined} id={panelId}
          aria-labelledby={hasSpark ? tabId : undefined}>
          <FinanceBars financials={snap.financials} />
        </figure>
      )}
    </div>
  );
}

function JurisdictionBar({ split }) {
  const [ref, width] = useWidth();
  const h = 34, gap = 2;
  const usable = width - gap * (split.parts.length - 1);
  let x = 0;
  return (
    <figure className="split">
      <div className="split__head">
        <h3 className="split__title">{split.year} taxes by jurisdiction</h3>
        <p className="split__total">Total, as filed <strong>{money(split.total)}</strong></p>
      </div>
      <div ref={ref} style={{ minHeight: h }}>
        {width > 0 && (
          <svg viewBox={`0 0 ${width} ${h}`} width="100%" className="split__bar" aria-hidden="true">
            {split.parts.map((p) => {
              const w = (p.amount / split.total) * usable;
              const x0 = x;
              x += w + gap;
              return (
                <g key={p.kind + p.name} className={`split--${p.kind}`}>
                  <rect x={x0} width={w} height={h} />
                  {w >= 62 && (
                    <text x={x0 + w / 2} y={h / 2} dy="0.35em" textAnchor="middle">
                      {moneyCompact(p.amount)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        )}
      </div>
      <ul className="band__list split__list">
        {split.parts.map((p) => (
          <li key={p.kind + p.name}>
            <span className={`split__swatch split--${p.kind}`} aria-hidden="true" />
            <span>{p.label}</span>
            <span className="band__fig">{money(p.amount)}</span>
            <span className="band__pct">{share(p.amount, split.total)}</span>
          </li>
        ))}
      </ul>
      <figcaption>
        Filed taxes divided by each jurisdiction's share under the {split.year - 1} levy rates.
        DOR's worksheet rates put the total at {money(split.worksheetIncrement)}.
      </figcaption>
    </figure>
  );
}

function CopyLink({ id, county }) {
  const [copied, setCopied] = useState(false);
  // Inside the iframe, location is still the GitHub Pages URL, so this
  // yields the canonical standalone link in both contexts.
  const url = `${window.location.origin}${window.location.pathname}?${county.query}district=${id}`;
  return (
    <button
      className="copylink"
      onClick={() => {
        navigator.clipboard.writeText(url).then(
          () => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          },
          () => window.prompt("Copy this link:", url)
        );
      }}
    >
      {copied ? "Link copied ✓" : "Copy link to this district"}
    </button>
  );
}

function Lifecycle({ createdDate, terminationDate }) {
  if (!createdDate || !terminationDate) return null;
  const start = new Date(createdDate).getTime();
  const end = new Date(terminationDate).getTime();
  const pct = Math.min(100, Math.max(0, ((Date.now() - start) / (end - start)) * 100));
  return (
    <div className="lifecycle">
      <span className="lifecycle__date">{createdDate.slice(0, 4)}</span>
      <div className="lifecycle__track">
        <span className="lifecycle__elapsed" style={{ width: `${pct}%` }} />
      </div>
      <span className="lifecycle__date">{terminationDate.slice(0, 4)}</span>
    </div>
  );
}

export default function District({ snap, county, agreements, maxAbsOutlook, life, taxYear, request }) {
  const [open, setOpen] = useState(Boolean(request));
  const name = `${titleCase(snap.municipality)} TID ${snap.tidNumber.replace(/^0+/, "")}`;
  const verdict = VERDICTS[snap.verdict];
  const ann = annotations[snap.id];
  const judged = snap.verdict === "ahead" || snap.verdict === "short";
  const unsplit = county.unsplit.find((u) => u.id === snap.id && u.year === snap.fin?.year);
  const split = unsplit ? null : jurisdictionSplit(snap);
  const bar = life && lifeBar(snap, life);
  const rootRef = useRef(null);

  // Asked for by a deep link or the opening chart: open first, then bring into
  // view. A new object each time, so picking the same district again returns to it.
  const shown = useRef(null);
  useEffect(() => {
    if (!request || shown.current === request) return;
    if (!open) {
      setOpen(true);
      return;
    }
    shown.current = request;
    bringIntoView(rootRef.current);
  }, [request, open]);

  return (
    <div ref={rootRef} className={`district district--${snap.verdict}`}>
      <button
        className="district__row"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        <div className="cell cell--name">
          <span className="cell__muni">{name}</span>
          {ann && <span className="cell__place">{ann.name}</span>}
        </div>
        <TrendLine name={name} values={snap.values} years={county.valueYears} />
        <div className="cell cell--num">
          <span className="cell__label">Increment</span>
          <span className="cell__fig cell__fig--lead">{moneyCompact(snap.increment)}</span>
        </div>
        <div className="cell cell--num">
          <span className="cell__label">{snap.fin ? `${snap.fin.year} taxes` : "Taxes"}</span>
          <span className="cell__fig">{moneyCompact(snap.taxIncrement)}</span>
          {snap.fin && snap.fin.year !== taxYear && (
            <span className="cell__year" aria-hidden="true">in {snap.fin.year}</span>
          )}
        </div>
        <div className="cell cell--balance">
          <span className="cell__label">Filed outlook</span>
          <BalanceBar outlook={snap.outlook} maxAbs={maxAbsOutlook} />
          <span className="cell__fig cell__fig--outlook">{moneyCompact(snap.outlook)}</span>
        </div>
        <div className="cell cell--verdict">
          {verdict
            ? <span className={`chip chip--${snap.verdict}`}>{verdict.label}</span>
            : <span className="cell__none">No annual report yet</span>}
        </div>
        <span className="cell--life">
          <span className="cell__term">
            {snap.fin && (snap.staleTermDate
              ? `last filed ${snap.lastReportYear}`
              : (
                <>
                  <span className="cell__to">{snap.status === "terminated" ? "closed " : "to "}</span>
                  {snap.termYear ?? "—"}
                </>
              ))}
          </span>
          {bar && (
            <span className="life" aria-hidden="true">
              <span className="life__left" style={{ left: `${bar.start}%`, right: `${100 - bar.end}%` }} />
              <span className="life__gone" style={{ left: `${bar.start}%`, right: `${100 - bar.gone}%` }} />
              <span className="life__today" style={{ left: `${bar.today}%` }} />
            </span>
          )}
        </span>
        <span className="district__mark" aria-hidden="true" />
      </button>

      {open && (
        <div className="district__detail">
          <p className="detail__blurb">
            {ann && `${ann.note} `}
            {`Type: ${snap.tidTypeDesc}. `}
            {!snap.fin
              ? "On DOR's roster, with no annual report filed yet."
              : `${verdict.blurb}. Created ${snap.createdDate?.slice(0, 4) ?? "—"}, ${
                  snap.status === "terminated"
                    ? snap.staleTermDate
                      ? `last annual report filed ${snap.lastReportYear}`
                      : `terminated ${snap.terminationDate?.slice(0, 4) ?? "—"}`
                    : `terminates ${snap.terminationDate?.slice(0, 4) ?? "—"}`}.`}
            {snap.crossCounty &&
              ` ${titleCase(snap.municipality)} spans county lines: value shown is the ${countyName(county.name)} County portion; finances cover the whole district${snap.filesUnderCounty !== county.name ? `, filed under ${countyName(snap.filesUnderCounty)} County` : ""}.`}
          </p>
          {!snap.staleTermDate && (
            <Lifecycle createdDate={snap.createdDate} terminationDate={snap.terminationDate} />
          )}
          {judged && <Arithmetic snap={snap} />}
          {(snap.fin || snap.values.length > 1) && <ChartTabs snap={snap} />}
          {split && <JurisdictionBar split={split} />}
          {unsplit && (
            <p className="detail__blurb">
              {unsplit.year} taxes by jurisdiction are not shown: {unsplit.reason}.
            </p>
          )}
          {agreements && <Deal agreements={agreements} />}
          <dl className="detail__figures">
            <div><dt>Base value</dt><dd>{money(snap.val?.baseValue)}</dd></div>
            <div><dt>Current value</dt><dd>{money(snap.val?.currentValue)}</dd></div>
            <div><dt>Value growth</dt><dd>{multiple(snap.growth)}</dd></div>
            {snap.fin && (
              <div><dt>Taxes since {snap.firstFinYear}</dt><dd>{money(snap.cumTaxes)}</dd></div>
            )}
            {snap.fin && !judged && (
              <>
                <div><dt>Remaining costs</dt><dd>{money(snap.fin.futureProjectCosts)}</dd></div>
                <div><dt>Projected revenue</dt><dd>{money(snap.fin.futureProjectRevenue)}</dd></div>
                <div><dt>Fund balance</dt><dd>{money(snap.fin.endingBalance)}</dd></div>
                <div><dt>Filed outlook</dt><dd>{money(snap.fin.surplus)}</dd></div>
              </>
            )}
          </dl>
          <CopyLink id={snap.id} county={county} />
        </div>
      )}
    </div>
  );
}
