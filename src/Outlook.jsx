import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { useWidth } from "./District.jsx";
import { VERDICTS, extent, moneyCompact, timeline, titleCase } from "./scorecard.js";

const LABEL_CHAR = 6.7, LABEL_H = 16;
const TICKS = [1e5, 1e6, 1e7, 1e8];
const YEAR_MS = 1600; // how long each year holds while playing

const name = (s) => `${titleCase(s.municipality)} TID ${s.tidNumber.replace(/^0+/, "")}`;
// Fraction of a year matters: many districts end in the same one.
const endYear = (s) =>
  s.termYear + (new Date(s.terminationDate) - new Date(`${s.termYear}-01-01`)) / (365.25 * 864e5);

// Where each circle goes. Heights share a square-root scale, like the balance
// bars, so small outlooks stay visible; area is proportional to increment.
// `span` is every set of districts the scales must fit: today's alone until the
// reader moves through the years, then all of them, so the scales hold still.
function layout(snaps, span, width) {
  const narrow = width < 560;
  const h = narrow ? 440 : 420;
  const maxR = (narrow ? 24 : 36) * Math.min(1, Math.sqrt(45 / Math.max(...span.map((set) => set.length))));
  const top = 30, bottom = 34;
  const all = span.flat();
  const up = Math.sqrt(Math.max(...all.map((s) => s.fin.surplus), 0));
  const down = Math.sqrt(Math.max(...all.map((s) => -s.fin.surplus), 0));
  // Each side keeps room for a circle resting on the line.
  const plot = h - top - bottom - 2 * maxR;
  const k = plot / (up + down || 1);
  const zero = up + down ? top + maxR + up * k : (top + h - bottom) / 2;
  const y = (v) => zero - Math.sign(v) * Math.sqrt(Math.abs(v)) * k;

  const ends = all.map(endYear);
  const mid = (Math.min(...ends) + Math.max(...ends)) / 2;
  const half = Math.max((Math.max(...ends) - Math.min(...ends)) / 2, 2);
  const x = (year) => width / 2 + ((year - mid) / half) * (width / 2 - maxR - 4);

  const biggest = Math.max(...all.map((s) => s.increment ?? 0), 1);
  const spot = (snap) => ({ x: x(endYear(snap)), y: y(snap.fin.surplus) });
  const marks = snaps
    .map((snap) => ({
      snap,
      ...spot(snap),
      r: Math.max(4, Math.sqrt(Math.max(snap.increment ?? 0, 0) / biggest) * maxR),
    }))
    .sort((a, b) => b.r - a.r); // small circles draw on top

  const step = half * 2 > (narrow ? 14 : 24) ? 10 : half * 2 > 6 ? 5 : 1;
  const years = [];
  for (let year = Math.ceil((mid - half) / step) * step; year <= mid + half; year += step) {
    years.push({ year, x: x(year) });
  }
  const ticks = TICKS.flatMap((v) => [v, -v])
    .map((v) => ({ v, y: y(v) }))
    .filter((t) => t.y > top + 6 && t.y < h - bottom - 6 && Math.abs(t.y - zero) > 26);
  const floor = h - bottom;
  // The scales and the break-even line, which names must not cover.
  const taken = [
    { x: 0, y: 0, w: 60, h: 22 },
    { x: 0, y: floor - 24, w: 60, h: 24 },
    { x: 0, y: zero - 2, w: width, h: 4 },
    { x: 0, y: floor, w: width, h: bottom },
    ...ticks.map((t) => ({ x: 0, y: t.y - 17, w: 62, h: 17 })),
  ];
  return { h, zero, spot, marks, years, ticks, floor, labels: placeLabels(marks, taken, width, narrow ? 4 : 8) };
}

// Name the furthest outliers and the largest districts, wherever a name fits
// without covering a circle, another name or the scale.
function placeLabels(marks, taken, width, limit) {
  const byOutlook = [...marks].sort((a, b) => a.snap.fin.surplus - b.snap.fin.surplus);
  const wanted = [...new Set([
    byOutlook[0], byOutlook.at(-1), marks[0],
    byOutlook[1], byOutlook.at(-2), marks[1], marks[2], ...byOutlook.slice(2, 5),
  ])].filter(Boolean);
  const placed = [];
  for (const m of wanted) {
    if (placed.length === limit) break;
    const text = name(m.snap);
    const w = text.length * LABEL_CHAR;
    const spots = [
      { x: m.x + m.r + 5, y: m.y - LABEL_H / 2 },
      { x: m.x - m.r - 5 - w, y: m.y - LABEL_H / 2 },
      { x: m.x - w / 2, y: m.y - m.r - LABEL_H - 2 },
      { x: m.x - w / 2, y: m.y + m.r + 2 },
    ];
    const spot = spots.find((s) =>
      s.x >= 0 && s.x + w <= width && s.y >= 0 &&
      !taken.some((t) => s.x < t.x + t.w && t.x < s.x + w && s.y < t.y + t.h && t.y < s.y + LABEL_H) &&
      !placed.some((p) => s.x < p.x + p.w + 4 && p.x < s.x + w + 4 && Math.abs(s.y - p.y) < LABEL_H) &&
      !marks.some((o) => {
        const dx = Math.max(s.x - o.x, 0, o.x - s.x - w);
        const dy = Math.max(s.y - o.y, 0, o.y - s.y - LABEL_H);
        return Math.hypot(dx, dy) < o.r + 1;
      }));
    if (spot) placed.push({ ...spot, w, text });
  }
  return placed;
}

// The circle under the pointer, smallest first; near misses count, so the
// small ones can be hit with a thumb.
function nearest(marks, px, py) {
  let best = null;
  for (const m of marks) {
    const gap = Math.hypot(px - m.x, py - m.y) - m.r;
    if (gap > 12) continue;
    const score = gap > 0 ? 1000 + gap : m.r;
    if (!best || score < best.score) best = { m, score };
  }
  return best?.m ?? null;
}

// Counties where no active district has filed yet have nothing to plot.
export default function Outlook({ snaps, place, arrival, onSelect }) {
  const active = snaps.filter((s) => s.status === "active");
  const filed = active.filter((s) => s.fin);
  if (!filed.length) return null;
  return <Chart snaps={snaps} unfiled={active.length - filed.length} place={place} arrival={arrival} onSelect={onSelect} />;
}

function headline(filed, past) {
  const short = filed.filter((s) => s.verdict === "short").length;
  const one = short === 1 || filed.length === 1;
  const verb = past ? (one ? "was" : "were") : one ? "is" : "are";
  return `${short} of ${filed.length} ${filed.length === 1 ? "district" : "districts"} ${verb} projected short`;
}

function caution(filed) {
  const short = filed.filter((s) => s.verdict === "short").length;
  const zeroRevenue = filed.filter((s) => s.zeroRevenue).length;
  if (!zeroRevenue) return null;
  const who = zeroRevenue < short ? `${zeroRevenue} of the ${short}`
    : short === 1 ? "It" : short === 2 ? "Both" : `All ${short}`;
  return `${who} filed $0 in projected revenue.`;
}

// Text that changes with the year, holding room for its longest version so the
// chart below stays put.
function Steady({ text, versions }) {
  return (
    <span className="steady">
      <span>{text}</span>
      {versions.map((v, i) => <span key={i} className="steady__room" aria-hidden="true">{v}</span>)}
    </span>
  );
}

// Every district that appears in any year, each with where it sits in the years
// it is missing from: its first or last spot, shrunk to nothing.
function roster(frames) {
  const seen = new Map();
  frames.forEach(({ snaps }, i) => snaps.forEach((snap) => {
    const entry = seen.get(snap.id);
    if (entry) entry.last = snap;
    else seen.set(snap.id, { id: snap.id, from: i, first: snap, last: snap });
  }));
  // One fixed order, since moving a circle in the page cuts off its motion.
  // Small ones draw on top.
  return [...seen.values()].sort((a, b) => (b.last.increment ?? 0) - (a.last.increment ?? 0));
}

// The county's outline where the map left it, in the chart's own coordinates.
// `cx`, `cy` is its middle, which the districts spread out from.
function landing({ shape, scale, x, y }, box) {
  const { cx, cy } = extent(shape.path);
  const left = x - box.left, top = y - box.top;
  return {
    shape,
    transform: `translate(${left} ${top}) scale(${scale})`,
    cx: left + cx * scale,
    cy: top + cy * scale,
  };
}

function Chart({ snaps, unfiled, place, arrival, onSelect }) {
  const [ref, width] = useWidth();
  const [origin, setOrigin] = useState(null);
  // Before the first paint, so the outline never jumps. A reader who had
  // scrolled down the map still lands on the headline.
  useLayoutEffect(() => {
    if (!arrival) return;
    const section = ref.current.closest("section");
    if (section.getBoundingClientRect().top < 0) section.scrollIntoView();
    setOrigin(landing(arrival, ref.current.getBoundingClientRect()));
  }, [arrival]);
  const [hovered, setHovered] = useState(null);
  const frames = useMemo(() => timeline(snaps), [snaps]);
  const circles = useMemo(() => roster(frames), [frames]);
  const end = frames.length - 1;
  const [step, setStep] = useState(end);
  const [playing, setPlaying] = useState(false);
  const [toured, setToured] = useState(false);

  useEffect(() => {
    if (!playing) return;
    if (step === end) { setPlaying(false); return; }
    const timer = setTimeout(() => setStep(step + 1), YEAR_MS);
    return () => clearTimeout(timer);
  }, [playing, step, end]);

  const goTo = (i) => { setToured(true); setStep(i); };
  const { year, snaps: filed } = frames[step];
  const past = step < end;
  const short = filed.filter((s) => s.verdict === "short").length;
  const note = caution(filed);
  const notes = frames.map((f) => caution(f.snaps)).filter(Boolean);
  const plot = width > 0
    ? layout(filed, toured ? frames.map((f) => f.snaps) : [filed], width)
    : null;
  const at = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    return nearest(plot.marks, e.clientX - box.left, e.clientY - box.top);
  };
  const hover = hovered && plot?.marks.find((m) => m.snap.id === hovered);

  return (
    <section className="outlook" aria-labelledby="outlook-title">
      <h2 id="outlook-title" className="outlook__title">
        <Steady text={headline(filed, past)}
          versions={toured ? frames.map((f, i) => headline(f.snaps, i < end)) : []} />
      </h2>
      <p className="outlook__dek">
        Each circle is an active district, sized by the property value locked as
        increment. Those below the line are short by their own filings. Select
        one for its details.
      </p>
      {(note || (toured && notes.length > 0)) && (
        <p className="outlook__caution">
          <Steady text={note} versions={toured ? notes : []} />
        </p>
      )}
      {end > 0 && (
        <div className="years">
          <button className="years__play" onClick={() => {
            if (!playing && step === end) goTo(0);
            setPlaying(!playing);
          }}>
            <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
              <path d={playing ? "M1 0h3.5v12H1zM7.5 0H11v12H7.5z" : "M1.5 0 12 6 1.5 12z"} />
            </svg>
            {playing ? "Pause" : "Play"}
          </button>
          <div className="years__track">
            <input type="range" min="0" max={end} step="1" value={step}
              aria-label="Report year" aria-valuetext={`${year}: ${headline(filed, past)}`}
              style={{ "--done": step / end }}
              onChange={(e) => { setPlaying(false); goTo(Number(e.target.value)); }} />
            <div className="years__ticks" aria-hidden="true">
              {frames.map((f, i) => (
                <span key={f.year} className={i === step ? "years__tick--on" : undefined}><span>{f.year}</span></span>
              ))}
            </div>
          </div>
        </div>
      )}
      <div ref={ref} className="outlook__plot" style={{ minHeight: 420 }}>
        {plot && (
          <svg viewBox={`0 0 ${width} ${plot.h}`} width="100%" role="img"
            aria-label={`${place}, ${year} reports: ${filed.length} active districts by filed outlook and scheduled end year; ${short} fall short. The list below has the latest figures.`}
            className={`${hover ? "outlook__svg--hit" : ""} ${toured ? "outlook__svg--toured" : ""} ${origin ? "outlook__svg--arriving" : ""}`}
            style={origin && { "--from": `translate(${origin.cx}px, ${origin.cy}px)` }}
            onPointerMove={(e) => setHovered(at(e)?.snap.id ?? null)}
            onPointerLeave={() => setHovered(null)}
            onClick={(e) => { const m = at(e); if (m) onSelect(m.snap.id); }}>
            <rect className="outlook__below" x="0" y={plot.zero} width={width} height={plot.floor - plot.zero} />
            {plot.ticks.map((t) => (
              <line key={t.v} className="outlook__grid" x1="0" x2={width} y1={t.y} y2={t.y} />
            ))}
            {toured && (
              <text className="outlook__bigyear" x={width - 6} y={plot.zero - 14}
                style={{ fontSize: Math.min(width * 0.26, plot.zero * 0.7, 190) }}>{year}</text>
            )}
            {origin && (
              <g className="arrival" aria-hidden="true">
                <path className={`county county--${origin.shape.shade}`} d={origin.shape.path} transform={origin.transform} />
                <text className="county__name county__name--big" x={origin.cx} y={origin.cy}
                  fontSize="34" strokeWidth="6" dy="0.35em">{origin.shape.name}</text>
              </g>
            )}
            {circles.map((c) => {
              const m = plot.marks.find((o) => o.snap.id === c.id);
              const snap = m?.snap ?? (step < c.from ? c.first : c.last);
              const { x, y } = plot.spot(snap);
              return (
                <circle key={c.id} r={m ? m.r : 0}
                  style={{ transform: `translate(${x}px, ${y}px)`, r: `${m ? m.r : 0}px` }}
                  className={`outlook__mark outlook__mark--${snap.verdict}${m ? "" : " outlook__mark--gone"}`} />
              );
            })}
            <line className="outlook__zero" x1="0" x2={width} y1={plot.zero} y2={plot.zero} />
            {plot.ticks.map((t) => (
              <text key={t.v} className="outlook__tick" x="4" y={t.y - 4}>{moneyCompact(t.v)}</text>
            ))}
            <text className="outlook__side" x="4" y="16">{VERDICTS.ahead.label}</text>
            <text className="outlook__side" x="4" y={plot.floor - 8}>{VERDICTS.short.label}</text>
            <g key={step} className="outlook__names">
              {plot.labels.map((l) => (
                <text key={l.text} className="outlook__name" x={l.x} y={l.y + 12}>{l.text}</text>
              ))}
            </g>
            {plot.years.map((t) => (
              <text key={t.year} className="outlook__year" x={t.x} y={plot.h - 10}
                textAnchor={t.x < 20 ? "start" : t.x > width - 20 ? "end" : "middle"}>{t.year}</text>
            ))}
            {hover && <circle className="outlook__ring" r={hover.r + 2}
              style={{ transform: `translate(${hover.x}px, ${hover.y}px)`, r: `${hover.r + 2}px` }} />}
          </svg>
        )}
        {hover && (
          <div className="charttip outlook__tip" style={{
            left: Math.min(Math.max(hover.x, 112), width - 112),
            ...(hover.y > 130
              ? { top: "auto", bottom: plot.h - hover.y + hover.r + 8 }
              : { top: hover.y + hover.r + 8 }),
          }}>
            <span className="charttip__year">{name(hover.snap)}</span>
            <span className="charttip__row"><span>{VERDICTS[hover.snap.verdict].label}</span>{moneyCompact(hover.snap.fin.surplus)}</span>
            <span className="charttip__row"><span>Increment</span>{moneyCompact(hover.snap.increment)}</span>
            <span className="charttip__row"><span>Scheduled end</span>{hover.snap.termYear}</span>
          </div>
        )}
      </div>
      <p className="outlook__note">
        Left to right: scheduled end year. Height: filed outlook, marked by the
        circle's center, on a square-root scale so small amounts stay visible.
        {toured && " Each year shows that year's annual reports, sized by the value certified the next year and placed by the end dates now on file."}
        {unfiled > 0 && ` Not shown: ${unfiled} new ${unfiled === 1 ? "district" : "districts"} with no annual report yet.`}
      </p>
    </section>
  );
}
