import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { useWidth } from "./District.jsx";
import DistrictTip from "./DistrictTip.jsx";
import { CHART_H, LAYOUTS, markKey, name, pick, yearly } from "./chartLayouts.js";
import { VERDICTS, extent, moneyCompact, shortCaution, shortHeadline, timeline } from "./scorecard.js";

const YEAR_MS = 1600; // how long each year holds while playing

// The three forms a reader can switch between.
const VIEWS = [
  { key: "skyline", label: "Skyline",
    dek: "Each bar is an active district, wider where more property value is locked as increment.",
    note: "Left to right: furthest ahead to furthest short. Height: filed outlook, on a square-root scale so small amounts stay visible. Every bar has a minimum width." },
  { key: "bubbles", label: "Bubbles",
    dek: "Each circle is an active district, sized by the property value locked as increment.",
    note: "Left to right: scheduled end year, with crowded circles eased apart. Height: filed outlook, marked by the end of each stem, on a square-root scale so small amounts stay visible." },
  { key: "paths", label: "Paths",
    dek: "Each line is an active district, thicker where more property value is locked as increment.",
    note: "Left to right: report year. Height: filed outlook, on a square-root scale so small amounts stay visible." },
];
// In a county that has only ever had one district, a skyline of its years.
const YEARLY = { ...VIEWS[0],
  dek: "Each bar is a year of the county's one district, wider where more value is locked as increment.",
  note: "Left to right: report year. Height: filed outlook, on a square-root scale so small amounts stay visible. Every bar has a minimum width." };
const dekOf = (v) => `${v.dek} Those below the line are short by their own filings. Select one for its details.`;

// Counties where no active district has filed yet have nothing to plot.
export default function Outlook({ snaps, place, arrival, onSelect }) {
  const active = snaps.filter((s) => s.status === "active");
  const filed = active.filter((s) => s.fin);
  if (!filed.length) return null;
  return <Chart snaps={snaps} unfiled={active.length - filed.length} place={place} arrival={arrival} onSelect={onSelect} />;
}

function headline(filed, past) {
  const short = filed.filter((s) => s.verdict === "short").length;
  return shortHeadline(short, filed.length, past);
}

function caution(filed) {
  const short = filed.filter((s) => s.verdict === "short").length;
  const zeroRevenue = filed.filter((s) => s.zeroRevenue).length;
  return zeroRevenue ? shortCaution(zeroRevenue, short) : null;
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

// A district's filed outlook in each year the chart shows it.
function trendOf(frames, id) {
  return frames.flatMap(({ snaps }) => snaps.filter((s) => s.id === id)
    .map((s) => ({ year: s.fin.year, surplus: s.fin.surplus, verdict: s.verdict })));
}

// Beside the district where a side has room. On phones, above or below it, or
// across the break-even line from a bar.
const TIP = { w: 256, h: 260 };
function tipSpot({ x, y, w, h }, zero, view, width) {
  const gap = w / 2 + 12;
  const top = Math.min(Math.max(y - TIP.h / 2, 0), CHART_H - TIP.h);
  if (x + gap + TIP.w <= width) return { left: x + gap, top, transform: "none" };
  if (x - gap - TIP.w >= 0) return { left: x - gap - TIP.w, top, transform: "none" };
  const left = Math.min(Math.max(x, TIP.w / 2), width - TIP.w / 2);
  const above = view === "skyline" ? y > zero : y > CHART_H / 2;
  const edge = view === "skyline" ? zero : above ? y - h / 2 : y + h / 2;
  return above ? { left, top: "auto", bottom: CHART_H - edge + 12 } : { left, top: edge + 12 };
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
  // One fixed order, since moving a mark in the page cuts off its motion.
  // Small ones draw on top.
  return [...seen.values()].sort((a, b) => (b.last.increment ?? 0) - (a.last.increment ?? 0));
}

// The county's outline where the map left it, in the chart's own coordinates.
// `cx`, `cy` is its middle, where its name goes.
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

const boxOf = ({ left, top, w, h, rx }, grow = 0) => ({
  x: `${left - grow}px`, y: `${top - grow}px`,
  width: `${w + 2 * grow}px`, height: `${h + 2 * grow}px`, rx: `${rx + grow}px`,
});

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
  const solo = end > 0 && circles.length === 1;
  const inYears = (v) => solo && v === "skyline";
  // As a county opens, its bars go up from left to right.
  const builds = (x) => `${(origin ? 0.3 : 0.1) + (x / width) * 0.9}s`;
  const [step, setStep] = useState(end);
  const [playing, setPlaying] = useState(false);
  const [toured, setToured] = useState(false);
  const [view, setView] = useState("skyline");
  const [switched, setSwitched] = useState(false);
  const [lead, setLead] = useState(end); // the year whose bar becomes the circle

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
  // The scales fit today's districts alone until the reader moves through the
  // years, then every year's, so they hold still. Paths always show every year.
  const plot = width > 0
    ? inYears(view) ? yearly(frames.map((f) => f.snaps), width, step)
    : LAYOUTS[view](filed, toured || view === "paths" ? frames.map((f) => f.snaps) : [filed], width, step)
    : null;
  const at = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    return pick(view, plot, e.clientX - box.left, e.clientY - box.top);
  };
  const hover = hovered && plot?.marks.find((m) => markKey(m) === hovered);
  // One box for each district, or for each year of the only one.
  const boxes = plot && (solo
    ? frames.map(({ year, snaps: [snap] }, i) => {
      const box = inYears(view) ? plot.marks[i] : i === lead ? plot.marks[0] : null;
      return { key: year, box, snap: box?.snap ?? (inYears(view) ? snap : filed[0]) };
    })
    : circles.map((c) => {
      const box = plot.marks.find((o) => o.snap.id === c.id);
      return { key: c.id, box, snap: box?.snap ?? (step < c.from ? c.first : c.last) };
    }));
  const views = VIEWS.filter((v) => v.key !== "paths" || end > 0).map((v) => (inYears(v.key) ? YEARLY : v));
  const shown = views.find((v) => v.key === view);

  return (
    <section className="outlook" aria-labelledby="outlook-title">
      <h2 id="outlook-title" className="outlook__title">
        <Steady text={headline(filed, past)}
          versions={toured ? frames.map((f, i) => headline(f.snaps, i < end)) : []} />
      </h2>
      <p className="outlook__dek"><Steady text={dekOf(shown)} versions={views.map(dekOf)} /></p>
      {(note || (toured && notes.length > 0)) && (
        <p className="outlook__caution">
          <Steady text={note} versions={toured ? notes : []} />
        </p>
      )}
      <div className="outlook__controls">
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
        <div className="views" role="group" aria-label="Chart type">
          {views.map((v) => (
            <button key={v.key} aria-pressed={v.key === view}
              onClick={() => { if (inYears(view)) setLead(step); setSwitched(true); setHovered(null); setView(v.key); }}>{v.label}</button>
          ))}
        </div>
      </div>
      <div ref={ref} className="outlook__plot" style={{ minHeight: CHART_H }}>
        {plot && (
          <svg viewBox={`0 0 ${width} ${CHART_H}`} width="100%" role="img"
            aria-label={`${place}, ${year} reports: ${filed.length} active districts by filed outlook; ${short} fall short. The list below has the latest figures.`}
            className={`${hover ? "outlook__svg--hit" : ""} ${toured || switched ? "outlook__svg--moving" : "outlook__svg--opening"} ${origin ? "outlook__svg--arriving" : ""}`}
            style={{ "--zero": `${plot.zero}px` }}
            onPointerMove={(e) => setHovered(at(e))}
            onPointerLeave={() => setHovered(null)}
            onClick={(e) => { const id = at(e); if (id) onSelect(solo ? circles[0].id : id); }}>
            <rect className="outlook__below" x="0" y={plot.zero} width={width} height={plot.floor - plot.zero} />
            {plot.ticks.map((t) => (
              <line key={t.v} className="outlook__grid" x1="0" x2={width} y1={t.y} y2={t.y} />
            ))}
            {toured && view !== "paths" && !inYears(view) && (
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
            {plot.lines && (
              <g className="outlook__lines">
                <clipPath id="outlook-so-far">
                  <rect y="0" height={CHART_H} style={{ x: 0, width: `${plot.now}px` }} />
                </clipPath>
                {plot.lines.map((l) => <path key={l.id} className="outlook__ahead" d={l.d} />)}
                <g clipPath="url(#outlook-so-far)">
                  {plot.lines.map((l) => (
                    <path key={l.id} d={l.d} strokeWidth={l.width}
                      className={`outlook__line outlook__line--${l.verdict}${l.id === hovered ? " outlook__line--on" : ""}`} />
                  ))}
                </g>
              </g>
            )}
            {plot.stems && (
              <g className="outlook__stems">
                {plot.stems.map((t) => (
                  <rect key={t.id} className={`outlook__stem--${t.verdict}`}
                    style={{ x: `${t.x - 1.25}px`, y: `${t.top}px`, width: "2.5px", height: `${t.h}px` }} />
                ))}
              </g>
            )}
            {boxes.map(({ key, box, snap }) => {
              const at = box ?? plot.gone(snap);
              return (
                <rect key={key} style={{ ...boxOf(at), animationDelay: builds(at.left) }}
                  className={`outlook__mark outlook__mark--${snap.verdict}${box ? "" : " outlook__mark--gone"}`} />
              );
            })}
            {plot.amounts?.map((a) => (
              <text key={a.year} className="outlook__name outlook__amount" x={a.x} y={a.y}
                style={{ fontSize: a.size, animationDelay: toured || switched ? "0.7s" : builds(a.x + 0.3 * width) }}>{a.text}</text>
            ))}
            <line className="outlook__zero" x1="0" x2={width} y1={plot.zero} y2={plot.zero} />
            {plot.ticks.map((t) => (
              <text key={t.v} className="outlook__tick" y={t.y - 4}
                x={t.side === "right" ? width - 4 : 4} textAnchor={t.side === "right" ? "end" : "start"}>{moneyCompact(t.v)}</text>
            ))}
            <text className="outlook__side" y="16"
              x={view === "skyline" && !solo ? width - 4 : 4} textAnchor={view === "skyline" && !solo ? "end" : "start"}>{VERDICTS.ahead.label}</text>
            <text className="outlook__side" x={plot.shortAt.x + 4} y={plot.floor - 8}>{VERDICTS.short.label}</text>
            <g key={`${view}${step}`} className="outlook__names">
              {plot.inside?.map((l) => (
                <text key={`${l.town}${l.tid}`} className="outlook__inside" x={l.x} y={l.y - 2}>
                  {l.town}<tspan x={l.x} dy="14">TID {l.tid}</tspan>
                </text>
              ))}
              {plot.labels.map((l) => (
                <text key={`${l.text}${l.sub}`} className="outlook__name" x={l.x} y={l.y + 12}
                  style={{ animationDelay: builds(l.x + 0.3 * width) }}>
                  {l.text}{l.sub && <tspan x={l.x} dy="14">{l.sub}</tspan>}
                </text>
              ))}
            </g>
            {plot.years.map((t) => (
              <text key={t.year} className={`outlook__year${t.on ? " outlook__year--on" : ""}`} x={t.x} y={CHART_H - 10}
                textAnchor={t.x < 16 ? "start" : t.x > width - 16 ? "end" : "middle"}>{t.year}</text>
            ))}
            {hover && <rect key={hovered} className="outlook__ring" style={boxOf(hover, 2)} />}
          </svg>
        )}
        {hover && (
          <DistrictTip name={`${name(hover.snap)}${inYears(view) ? `, ${hover.key}` : ""}`} snap={hover.snap} trend={trendOf(frames, hover.snap.id)}
            style={tipSpot(hover, plot.zero, view, width)} />
        )}
      </div>
      <p className="outlook__note">
        {shown.note}
        {(toured || view === "paths" || inYears(view)) && " Each year shows that year's annual reports, sized by the value certified the next year."}
        {toured && view === "bubbles" && " Circles are placed by the end dates now on file."}
        {unfiled > 0 && ` Not shown: ${unfiled} new ${unfiled === 1 ? "district" : "districts"} with no annual report yet.`}
      </p>
    </section>
  );
}
