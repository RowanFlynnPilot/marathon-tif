import { useEffect, useState } from "react";
import { useWidth } from "./District.jsx";
import { tiles } from "./chartLayouts.js";
import { moneyCompact, share } from "./scorecard.js";

const LABELS = {
  school: "School districts",
  municipal: "Cities, villages and towns",
  county: "Counties",
  technical: "Technical colleges",
  special: "Special districts",
  undivided: "Not divided",
};
const TOP = 64, H = 284, GAP = 3; // each column's share and name stand above it
const TIP_W = 272, LISTED = 5;

const textWidth = (text) => text.length * 6.9;

// A column per kind of government, as wide as its share of the taxes, stacked
// with the governments in it, so every area is to one scale.
function columns(split, width) {
  const usable = width - GAP * (split.parts.length - 1);
  const size = width < 560 ? 24 : 38;
  let x = 0;
  return split.parts.map((p) => {
    const w = (p.amount / split.total) * usable;
    const col = { ...p, x, w, size, text: w >= size * 2, named: w >= textWidth(LABELS[p.kind]) };
    x += w + GAP;
    let y = TOP;
    col.cells = p.members.map((m) => {
      const cell = { ...m, y, h: (m.amount / p.amount) * (H - TOP) };
      y += cell.h;
      cell.labeled = cell.h >= 20 && textWidth(m.label) + 24 <= w;
      return cell;
    });
    return col;
  });
}

// A name over as many lines as its tile needs, or null where it can't fit.
function wrapped(label, w, h) {
  const lines = [""];
  for (const word of label.split(" ")) {
    const longer = `${lines.at(-1)} ${word}`.trim();
    if (textWidth(longer) <= w - 18) lines[lines.length - 1] = longer;
    else if (textWidth(word) > w - 18) return null;
    else lines.push(word);
  }
  return lines.length * 16 + 14 <= h ? lines : null;
}

// One column opened up to the chart's full width, a tile per government.
// Each starts from its strip in the column, in the --from variables.
function opened(col, width) {
  return tiles(col.members, width, H - TOP).map((t) => {
    const strip = col.cells.find((c) => c.label === t.label);
    const tile = { ...t, y: t.y + TOP };
    return {
      ...tile,
      lines: wrapped(t.label, t.w, t.h),
      from: { "--from-x": `${col.x}px`, "--from-y": `${strip.y}px`, "--from-w": `${col.w}px`, "--from-h": `${strip.h}px` },
    };
  });
}

function Tip({ col, total, label, style }) {
  const listed = col.members.slice(0, LISTED);
  const here = col.members.find((m) => m.label === label);
  if (!listed.includes(here)) listed.splice(-1, 1, here);
  const more = col.members.length - listed.length;
  return (
    <div className={`charttip ctip btip split--${col.kind}`} style={style}>
      <span className="ctip__name">{col.members.length > 1 ? LABELS[col.kind] : here.label}</span>
      <div className="btip__total">
        <span className="ctip__share">{share(col.amount, total)}</span>
        <span><b>{moneyCompact(col.amount)}</b> of {moneyCompact(total)}</span>
      </div>
      {col.members.length > 1 && (
        <ul className="btip__list">
          {listed.map((m) => (
            <li key={m.label} className={m === here ? "btip__on" : undefined}>
              <span>{m.label}</span><b>{moneyCompact(m.amount)}</b>
              <i style={{ width: `${(m.amount / col.members[0].amount) * 100}%` }} />
            </li>
          ))}
        </ul>
      )}
      {more > 0 && <span className="btip__more">and {more} more</span>}
      {col.members.length > 1 && <span className="btip__hint">Select to look inside</span>}
    </div>
  );
}

function TileTip({ col, tile, style }) {
  return (
    <div className={`charttip ctip btip split--${col.kind}`} style={style}>
      <span className="ctip__name">{tile.label}</span>
      <div className="btip__total">
        <span className="ctip__share">{share(tile.amount, col.amount)}</span>
        <span><b>{moneyCompact(tile.amount)}</b> of {moneyCompact(col.amount)}</span>
      </div>
    </div>
  );
}

// One kind's figures, opening to everyone in it: the keyboard, touch and
// screen-reader route to what the chart shows.
function Row({ part: { kind, amount, members }, total, ...hover }) {
  const several = members.length > 1;
  const figures = (
    <>
      <span className="band__label">{LABELS[kind]}</span>
      <span className="band__largest">
        {several ? `Largest: ${members[0].label}, ${moneyCompact(members[0].amount)}` : members[0].label}
      </span>
      <span className="band__amount">{moneyCompact(amount)}</span>
      <span className="band__pct">{share(amount, total)}</span>
    </>
  );
  const className = `band__row split--${kind}`;
  if (!several) return <div className={className} {...hover}><div className="band__head">{figures}</div></div>;
  return (
    <details className={className} {...hover}>
      <summary className="band__head">{figures}<span className="district__mark" aria-hidden="true" /></summary>
      <ul>
        {members.map((m) => (
          <li key={m.label}><span>{m.label}</span><span className="band__fig">{moneyCompact(m.amount)}</span></li>
        ))}
      </ul>
    </details>
  );
}

// Beside the column where a side has room, under the chart where none does.
function tipSpot({ x, w }, width, top = TOP) {
  if (x + w + 12 + TIP_W <= width) return { left: x + w + 12, top, transform: "none" };
  if (x - 12 - TIP_W >= 0) return { left: x - 12 - TIP_W, top, transform: "none" };
  return { left: Math.min(Math.max(x + w / 2, TIP_W / 2), width - TIP_W / 2), top: H + 8 };
}

// Whose tax rates made up the year's taxes, across a county's districts.
export default function TaxBand({ split }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null); // {kind, label}; a row sets only the kind
  const [inside, setInside] = useState(null); // the kind opened up
  const [left, setLeft] = useState(null); // the kind just closed, to shrink back from
  const cols = width > 0 ? columns(split, width) : [];
  const col = hover && cols.find((c) => c.kind === hover.kind);
  const cell = col?.cells.find((c) => c.label === hover.label);
  const open = cols.find((c) => c.kind === inside);
  const parts = open ? opened(open, width) : [];
  const tile = hover && parts.find((t) => t.label === hover.label);
  const divisible = split.parts.some((p) => p.members.length > 1);
  const undivided = split.parts.some((p) => p.kind === "undivided");

  // A tap leaves the tooltip up until the next one somewhere else.
  useEffect(() => {
    if (!cell && !tile) return;
    const away = (e) => { if (!ref.current.contains(e.target)) setHover(null); };
    document.addEventListener("click", away);
    return () => document.removeEventListener("click", away);
  }, [cell, tile]);

  const point = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - box.left, py = e.clientY - box.top;
    if (open) {
      const t = parts.find((o) => px >= o.x && px <= o.x + o.w && py >= o.y && py <= o.y + o.h);
      return setHover(t ? { kind: open.kind, label: t.label } : null);
    }
    const c = cols.find((o) => px <= o.x + o.w + GAP / 2) ?? cols.at(-1);
    const m = c.cells.find((o) => py <= o.y + o.h) ?? c.cells.at(-1);
    if (e.type === "click" && c.members.length > 1) {
      setHover(null);
      setInside(c.kind);
    } else {
      setHover({ kind: c.kind, label: m.label });
    }
  };
  const close = () => {
    setHover(null);
    setLeft(inside);
    setInside(null);
  };

  return (
    <section className="band" aria-labelledby="band-title">
      <h2 id="band-title" className="band__title">Whose taxes made up the {moneyCompact(split.total)}</h2>
      <p className="outlook__dek">
        Each local government's {split.year - 1} tax rate applies to the increment,
        but the money it raised went to the districts in {split.year}.
        {divisible && " Select a group to look inside."}
      </p>
      <div ref={ref} className="band__plot" style={{ minHeight: H }}>
        {width > 0 && (
          <svg viewBox={`0 0 ${width} ${H}`} width="100%" className="split__bar" aria-hidden="true"
            onPointerMove={(e) => e.pointerType !== "touch" && point(e)}
            onPointerLeave={(e) => e.pointerType !== "touch" && setHover(null)}
            onClick={point}>
            {open && (
              <g key={`in-${open.kind}`} className={`band__inside split--${open.kind}`}>
                <text className="band__share" x="0" y={TOP - 26} style={{ fontSize: open.size }}>{share(open.amount, split.total)}</text>
                <text className="band__kind" x="0" y={TOP - 8}>{LABELS[open.kind]}, {moneyCompact(open.amount)}</text>
                {parts.map((t) => (
                  <rect key={t.label} className="band__tile" x={t.x} y={t.y} width={t.w} height={t.h} style={t.from} />
                ))}
                {parts.filter((t) => t.lines).map((t) => (
                  <text key={t.label} className="band__name" x={t.x + 10} y={t.y + 20}>
                    {t.lines.map((l, i) => <tspan key={i} x={t.x + 10} dy={i && 16}>{l}</tspan>)}
                    {t.lines.length * 16 + 32 <= t.h && (
                      <tspan className="band__tilefig" x={t.x + 10} dy="18">{moneyCompact(t.amount)}</tspan>
                    )}
                  </text>
                ))}
                {tile && (
                  <rect className={`band__ring split--${open.kind}`} x={tile.x + 2} y={tile.y + 2}
                    width={Math.max(tile.w - 4, 0)} height={Math.max(tile.h - 4, 0)} />
                )}
              </g>
            )}
            {!open && cols.map((c) => (
              <g key={c.kind} className={[`split--${c.kind}`, col && col !== c && "band__dim", c.members.length > 1 && "band__live",
                left && (left === c.kind ? "band__shrink" : "band__return")].filter(Boolean).join(" ")}>
                <rect x={c.x} y={TOP} width={c.w} height={H - TOP} />
                {c.cells.slice(1).map((m) => (
                  <line key={m.label} className="band__rule" x1={c.x} x2={c.x + c.w} y1={m.y} y2={m.y} />
                ))}
                {c.text && (
                  <text className="band__share" x={c.x} y={TOP - 26} style={{ fontSize: c.size }}>
                    {share(c.amount, split.total)}
                  </text>
                )}
                {c.named && <text className="band__kind" x={c.x} y={TOP - 8}>{LABELS[c.kind]}</text>}
                {c.cells.filter((m) => m.labeled).map((m) => (
                  <text key={m.label} className="band__name" x={c.x + 12} y={m.y + Math.min(m.h / 2, 18) + 4}>{m.label}</text>
                ))}
              </g>
            ))}
            {!open && cell && (
              <rect className={`band__ring split--${col.kind}`} x={col.x + 1.25} y={cell.y + 1.25}
                width={Math.max(col.w - 2.5, 0)} height={Math.max(cell.h - 2.5, 0)} />
            )}
          </svg>
        )}
        {open && <button className="band__close" onClick={close}>Show all groups</button>}
        {tile && <TileTip col={open} tile={tile} style={tipSpot(tile, width, Math.min(tile.y, H - 110))} />}
        {!open && cell && <Tip col={col} total={split.total} label={cell.label} style={tipSpot(col, width)} />}
      </div>
      <div className="band__rows">
        {split.parts.map((p) => (
          <Row key={p.kind} part={p} total={split.total}
            onPointerEnter={(e) => e.pointerType !== "touch" && setHover({ kind: p.kind })}
            onPointerLeave={(e) => e.pointerType !== "touch" && setHover(null)} />
        ))}
      </div>
      <p className="outlook__note">
        This is not what each would have received without the districts. State
        limits on local levies and state school aid also affect that.
        {split.crossCounty > 0 &&
          ` Includes all taxes from ${split.crossCounty} ${split.crossCounty === 1 ? "district that crosses" : "districts that cross"} county lines.`}
        {undivided && " “Not divided” is taxes the state's worksheets can't split; those districts' entries say why."}
      </p>
    </section>
  );
}
