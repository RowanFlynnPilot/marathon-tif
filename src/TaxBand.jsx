import { useWidth } from "./District.jsx";
import { moneyCompact } from "./scorecard.js";

const LABELS = {
  school: "School districts",
  municipal: "Cities, villages and towns",
  county: "Counties",
  technical: "Technical colleges",
  special: "Special districts",
  undivided: "Not divided",
};

const share = (amount, total) => {
  const p = (amount / total) * 100;
  return p < 1 ? "Under 1%" : `${Math.round(p)}%`;
};

// Whose tax rates made up the year's taxes, across a county's districts.
export default function TaxBand({ split }) {
  const [ref, width] = useWidth();
  const h = 104, gap = 3;
  const usable = width - gap * (split.parts.length - 1);
  let x = 0;
  const segments = split.parts.map((p) => {
    const w = (p.amount / split.total) * usable;
    const x0 = x;
    x += w + gap;
    return { ...p, x: x0, w };
  });
  const size = width < 560 ? 24 : 38;
  const undivided = split.parts.some((p) => p.kind === "undivided");

  return (
    <section className="band" aria-labelledby="band-title">
      <h2 id="band-title" className="band__title">Whose taxes made up the {moneyCompact(split.total)}</h2>
      <p className="outlook__dek">
        Each local government's {split.year - 1} tax rate applies to the increment,
        but the money it raised went to the districts in {split.year}.
      </p>
      <div ref={ref} style={{ minHeight: h }}>
        {width > 0 && (
          <svg viewBox={`0 0 ${width} ${h}`} width="100%" className="split__bar" aria-hidden="true">
            {segments.map((s) => (
              <g key={s.kind} className={`split--${s.kind}`}>
                <rect x={s.x} width={s.w} height={h} />
                {s.w >= size * 2.3 && (
                  <text className="band__share" x={s.x + 12} y={h - 16} style={{ fontSize: size }}>
                    {share(s.amount, split.total)}
                  </text>
                )}
              </g>
            ))}
          </svg>
        )}
      </div>
      <ul className="band__list">
        {split.parts.map((p) => (
          <li key={p.kind}>
            <span className={`split__swatch split--${p.kind}`} aria-hidden="true" />
            <span className="band__label">{LABELS[p.kind]}</span>
            <span className="band__fig">{moneyCompact(p.amount)}</span>
            <span className="band__pct">{share(p.amount, split.total)}</span>
          </li>
        ))}
      </ul>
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
