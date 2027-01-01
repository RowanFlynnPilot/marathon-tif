import { useEffect, useRef, useState } from "react";
import Arithmetic from "./Arithmetic.jsx";
import { VERDICTS, countyName, jurisdictionSplit, money, moneyCompact, multiple, titleCase } from "./scorecard.js";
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
function TrendLine({ values, years }) {
  const w = 88, h = 26, pad = 3;
  const figs = values.map((v) => v.increment);
  const max = Math.max(...figs, 0);
  const min = Math.min(...figs, 0);
  const x = (year) => pad + ((year - years[0]) / (years[1] - years[0])) * (w - 2 * pad);
  const y = (v) => h - pad - ((v - min) / (max - min || 1)) * (h - 2 * pad);
  const end = values[values.length - 1];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="trend" aria-hidden="true">
      <line x1={pad} x2={w - pad} y1={y(0)} y2={y(0)} />
      <polyline points={values.map((v) => `${x(v.year)},${y(v.increment)}`).join(" ")} />
      {end && <circle cx={x(end.year)} cy={y(end.increment)} r="2.5" />}
    </svg>
  );
}

// Charts draw 1:1 with their rendered width (no viewBox stretching), so
// hover math is exact and text stays crisp at every size.
export function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    setWidth(ref.current.clientWidth);
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

function ChartTip({ x, width, children }) {
  // Widest tooltip (bar chart, full-dollar figures) runs ~220px; keep its
  // center far enough from the edges that it never bleeds out.
  const left = width < 240 ? width / 2 : Math.min(Math.max(x, 112), width - 112);
  return (
    <div className="charttip" style={{ left }}>
      {children}
    </div>
  );
}

// Thin labels when bands get tight (narrow phones): step 2, anchored so the
// most recent year always keeps its label.
function labelStep(gap) {
  return gap < 38 ? 2 : 1;
}

function Sparkline({ values }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const h = 210, pad = 14, top = 52, bottom = 30;
  const n = values.length;
  const max = Math.max(...values.map((v) => v.increment));
  const min = Math.min(...values.map((v) => v.increment), 0);
  const x = (i) => pad + (i / (n - 1)) * (width - 2 * pad);
  const y = (v) => h - bottom - ((v - min) / (max - min || 1)) * (h - top - bottom);
  const line = values.map((v, i) => `${x(i)},${y(v.increment)}`).join(" ");
  const step = labelStep((width - 2 * pad) / (n - 1));
  const onMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = (e.clientX - rect.left - pad) / (rect.width - 2 * pad);
    setHover(Math.max(0, Math.min(n - 1, Math.round(frac * (n - 1)))));
  };
  return (
    <div ref={ref} className="chartbox" style={{ minHeight: h }}
      onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
      {width > 0 && (
        <>
          <svg viewBox={`0 0 ${width} ${h}`} width="100%" className="spark" role="img"
            aria-label={`Increment ${values[0].year} to ${values[n - 1].year}`}>
            <polygon className="spark__area"
              points={`${x(0)},${h - bottom} ${line} ${x(n - 1)},${h - bottom}`} />
            <polyline points={line} fill="none" />
            {values.map((v, i) => (
              <g key={v.year}>
                <circle cx={x(i)} cy={y(v.increment)} r={hover === i ? 5.5 : 3.5} />
                {(n - 1 - i) % step === 0 && (
                  <text x={x(i)} y={h - 8}
                    textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}>
                    {v.year}
                  </text>
                )}
              </g>
            ))}
            {hover !== null && (
              <g className="spark__hover">
                <line x1={x(hover)} x2={x(hover)} y1={top - 8} y2={h - bottom} />
              </g>
            )}
          </svg>
          {hover !== null && (
            <ChartTip x={x(hover)} width={width}>
              <span className="charttip__year">{values[hover].year} increment</span>
              <span className="charttip__fig">{money(values[hover].increment)}</span>
            </ChartTip>
          )}
        </>
      )}
    </div>
  );
}

function FinanceBars({ financials }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const h = 210, pad = 12, top = 52, bottom = 24;
  const n = financials.length;
  const max = Math.max(
    ...financials.map((f) => Math.max(f.taxIncrement, f.debtPrincipal + f.debtInterest)),
    1
  );
  const band = (width - 2 * pad) / n;
  const bh = (v) => ((h - top - bottom) * v) / max;
  const onMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setHover(Math.max(0, Math.min(n - 1, Math.floor((e.clientX - rect.left - pad) / band))));
  };
  const hovered = hover !== null ? financials[hover] : null;
  return (
    <div ref={ref} className="chartbox" style={{ minHeight: h }}
      onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
      {width > 0 && (
        <>
          <svg viewBox={`0 0 ${width} ${h}`} width="100%" className="finbars" role="img"
            aria-label="Tax increment collected vs. debt service by year">
            {hover !== null && (
              <rect className="finbars__hi" x={pad + hover * band} width={band}
                y={top - 8} height={h - bottom - top + 8} />
            )}
            {financials.map((f, i) => {
              const x0 = pad + i * band;
              const debt = f.debtPrincipal + f.debtInterest;
              return (
                <g key={f.year}>
                  <rect className="finbars__incr" x={x0 + band * 0.14} width={band * 0.34}
                    y={h - bottom - bh(f.taxIncrement)} height={bh(f.taxIncrement)} />
                  <rect className="finbars__debt" x={x0 + band * 0.52} width={band * 0.34}
                    y={h - bottom - bh(debt)} height={bh(debt)} />
                  {(n - 1 - i) % labelStep(band) === 0 && (
                    <text x={x0 + band / 2} y={h - 8} textAnchor="middle">
                      {f.year}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          {hovered && (
            <ChartTip x={pad + hover * band + band / 2} width={width}>
              <span className="charttip__year">{hovered.year}</span>
              <span className="charttip__row">
                <span className="key key--incr">tax increment</span>
                {money(hovered.taxIncrement)}
              </span>
              <span className="charttip__row">
                <span className="key key--debt">debt service</span>
                {money(hovered.debtPrincipal + hovered.debtInterest)}
              </span>
            </ChartTip>
          )}
        </>
      )}
    </div>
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
          <Sparkline values={snap.values} />
          <figcaption>
            Increment, {snap.values[0].year}–{snap.val.year}: {money(snap.values[0].increment)} → {money(snap.val.increment)}
          </figcaption>
        </figure>
      ) : (
        <figure role={hasSpark ? "tabpanel" : undefined} id={panelId}
          aria-labelledby={hasSpark ? tabId : undefined}>
          <FinanceBars financials={snap.financials} />
          <figcaption>
            <span className="key key--incr">tax increment</span> vs{" "}
            <span className="key key--debt">debt service</span>, by year
          </figcaption>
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
      <h3 className="split__title">{split.year} taxes by jurisdiction</h3>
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
      <ul className="split__list">
        {split.parts.map((p) => (
          <li key={p.kind + p.name}>
            <span className={`split__swatch split--${p.kind}`} aria-hidden="true" />
            <span>{p.label}</span>
            <span className="split__fig">{money(p.amount)}</span>
          </li>
        ))}
        <li className="split__total">
          <span>Total, as filed</span>
          <span className="split__fig">{money(split.total)}</span>
        </li>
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

export default function District({ snap, county, agreements, maxAbsOutlook, taxYear, request }) {
  const [open, setOpen] = useState(Boolean(request));
  const verdict = VERDICTS[snap.verdict];
  const ann = annotations[snap.id];
  const judged = snap.verdict === "ahead" || snap.verdict === "short";
  const unsplit = county.unsplit.find((u) => u.id === snap.id && u.year === snap.fin?.year);
  const split = unsplit ? null : jurisdictionSplit(snap);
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
          <span className="cell__muni">
            {titleCase(snap.municipality)} TID {snap.tidNumber.replace(/^0+/, "")}
          </span>
          {ann && <span className="cell__place">{ann.name}</span>}
        </div>
        <TrendLine values={snap.values} years={county.valueYears} />
        <div className="cell cell--num">
          <span className="cell__label">Increment</span>
          <span className="cell__fig">{moneyCompact(snap.increment)}</span>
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
