import { useState } from "react";
import { useWidth } from "./District.jsx";
import { extent, moneyCompact, percent } from "./scorecard.js";
import wisconsin from "./wisconsin.json";

// Share of a county's reported districts that are short, in whole percents so
// a shade always agrees with the percentage shown beside it.
const SHADES = [
  { key: "none", label: "None short", fits: (p) => p === 0 },
  { key: "low", label: "Under 15%", fits: (p) => p > 0 && p < 15 },
  { key: "mid", label: "15–29%", fits: (p) => p >= 15 && p < 30 },
  { key: "high", label: "30–44%", fits: (p) => p >= 30 && p < 45 },
  { key: "top", label: "45% or more", fits: (p) => p >= 45 },
];
const UNFILED = { key: "unfiled", label: "No active district has reported" };
const NO_DISTRICT = { key: "nodistrict", label: "No district on record" };
const LEGEND = [...SHADES, UNFILED, NO_DISTRICT];

function shade(county) {
  if (!county) return NO_DISTRICT;
  if (!county.reportedCount) return UNFILED;
  const p = Math.round((county.shortCount / county.reportedCount) * 100);
  return SHADES.find((s) => s.fits(p));
}

const HOME = "marathon";

// Brings one county up to four-fifths of the frame.
function zoomTo({ path }) {
  const { w, h, cx, cy } = extent(path);
  const k = 0.8 * Math.min(wisconsin.width / w, wisconsin.height / h);
  return { k, x: wisconsin.width / 2 - cx * k, y: wisconsin.height / 2 - cy * k };
}

// Where the zoom leaves a county on screen. Worked out, not measured: the
// motion may not have finished drawing when the page turns.
function zoomedSpot(shape, svg) {
  const { a, e, f } = svg.getScreenCTM();
  const { k, x, y } = zoomTo(shape);
  return { scale: a * k, x: e + a * x, y: f + a * y };
}

export default function WisconsinMap({ index, leaving, onOpen }) {
  const [ref, width] = useWidth();
  const [hovered, setHovered] = useState(null);
  const [opening, setOpening] = useState(null);
  const top = index.statewide;
  const bySlug = Object.fromEntries(index.counties.map((c) => [c.slug, c]));
  const shapes = wisconsin.counties.map((shape) => {
    const county = bySlug[shape.slug];
    return { ...shape, county, shade: shade(county) };
  });
  const scale = width / wisconsin.width;
  const hover = !opening && shapes.find((s) => s.slug === hovered);
  // The county being zoomed into, or out of.
  const focus = shapes.find((s) => s.slug === (opening ?? leaving));
  const zoom = focus && zoomTo(focus);
  const motion = opening ? "statemap--opening" : leaving ? "statemap--leaving" : "";
  const labeled = shapes.filter((s) => s.shade.key === "top" || s.slug === HOME);

  return (
    <section className="outlook" aria-labelledby="map-title">
      <h2 id="map-title" className="outlook__title">
        {top.shortCount.toLocaleString("en-US")} of {top.reportedCount.toLocaleString("en-US")}{" "}
        districts are projected short
      </h2>
      <p className="outlook__dek">
        Each county is shaded by the share of its active districts that are
        short by their own filings. Select one for its districts.
      </p>
      {top.zeroRevenueCount > 0 && (
        <p className="outlook__caution">
          {top.zeroRevenueCount} of the {top.shortCount} filed $0 in projected revenue.
        </p>
      )}
      <div className={`statemap ${motion}`} style={zoom && { "--zoom": `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.k})` }}>
        <div className="statemap__legend">
          <table>
            <thead className="sr">
              <tr><th scope="col">Share of districts short</th><th scope="col">Counties</th></tr>
            </thead>
            <tbody>
              {LEGEND.map((l) => (
                <tr key={l.key}>
                  <th scope="row">
                    <svg className="statemap__swatch" width="22" height="16" aria-hidden="true">
                      <rect className={`county county--${l.key}`} x="0.5" y="0.5" width="21" height="15" />
                    </svg>
                    {l.label}
                  </th>
                  <td>{shapes.filter((s) => s.shade === l).length}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="outlook__note">
            Numbers at right count counties. Some counties have only a few
            districts, so one can move the share a lot; the table below gives
            the counts.
          </p>
        </div>
        <div ref={ref} className="statemap__plot">
          <svg viewBox={`0 0 ${wisconsin.width} ${wisconsin.height}`} width="100%" role="img"
            aria-label="Wisconsin counties shaded by the share of districts projected short. The table below has the same figures."
            onPointerLeave={() => setHovered(null)}>
            <defs>
              <pattern id="unfiled" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect className="county__hatchbase" width="16" height="16" />
                <rect className="county__hatch" width="5" height="16" />
              </pattern>
            </defs>
            <g className="statemap__ground">
              {shapes.map((s) => (
                <path key={s.slug} d={s.path}
                  className={`county county--${s.shade.key} ${s.county ? "county--live" : ""} ${s === focus ? "county--focus" : ""}`}
                  onPointerMove={() => setHovered(s.slug)}
                  onClick={s.county && !opening ? (e) => {
                    const svg = e.currentTarget.ownerSVGElement;
                    setOpening(s.slug);
                    onOpen({ slug: s.slug, name: s.name, path: s.path, shade: s.shade.key }, () => zoomedSpot(s, svg));
                  } : undefined} />
              ))}
              {/* Again, so neighbors' borders don't cover its outline. */}
              {shapes.filter((s) => !s.county).map((s) => (
                <path key={s.slug} d={s.path} className="county__empty" />
              ))}
            </g>
            {hover && <path d={hover.path} className="county__ring" />}
            <g className="statemap__names">
              {width > 0 && labeled.map((s) => (
                <text key={s.slug} className="county__name" x={s.center[0]} y={s.center[1]}
                  fontSize={12.5 / scale} strokeWidth={3 / scale} dy="0.35em">{s.name}</text>
              ))}
            </g>
            {opening && (
              <text className="county__name county__name--big" x={wisconsin.width / 2} y={wisconsin.height / 2}
                fontSize={34 / scale} strokeWidth={6 / scale} dy="0.35em">{focus.name}</text>
            )}
          </svg>
          {hover && (
            <div className="charttip outlook__tip" style={{
              left: Math.min(Math.max(hover.center[0] * scale, 112), width - 112),
              ...(hover.center[1] * scale > 170
                ? { top: "auto", bottom: (wisconsin.height - hover.center[1]) * scale + 34 }
                : { top: hover.center[1] * scale + 34 }),
            }}>
              <span className="charttip__year">{hover.name} County</span>
              {hover.county?.reportedCount > 0 ? (
                <>
                  <span className="charttip__row"><span>Short</span>{hover.county.shortCount} of {hover.county.reportedCount}</span>
                  <span className="charttip__row"><span>Share</span>{percent(hover.county.shortCount, hover.county.reportedCount)}</span>
                  {hover.county.shortCount > 0 && (
                    <span className="charttip__row"><span>Short, filed $0 revenue</span>{hover.county.zeroRevenueCount}</span>
                  )}
                </>
              ) : (
                <span className="charttip__row">{hover.shade.label}</span>
              )}
              {hover.county && (
                <span className="charttip__row"><span>Increment</span>{moneyCompact(hover.county.increment)}</span>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
