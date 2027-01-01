import { VERDICTS, moneyCompact, shortCaution } from "./scorecard.js";

const W = 224, H = 62, PAD = 7;

// Filed outlook by year, in square roots like the chart's heights but fitted to
// this district. Solid line: break-even. Ringed: the year on show.
function Trend({ trend, year }) {
  const heights = trend.map((t) => Math.sign(t.surplus) * Math.sqrt(Math.abs(t.surplus)));
  const max = Math.max(...heights, 0), min = Math.min(...heights, 0);
  const x = (i) => (trend.length === 1 ? W / 2 : PAD + (i / (trend.length - 1)) * (W - 2 * PAD));
  const y = (v) => (max === min ? H / 2 : PAD + ((max - v) / (max - min)) * (H - 2 * PAD));
  const now = trend.findIndex((t) => t.year === year);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="dtip__trend" aria-hidden="true">
        <line className="dtip__zero" x1="0" x2={W} y1={y(0)} y2={y(0)} />
        <polyline points={heights.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
        {trend.map((t, i) => (
          <circle key={t.year} className={`outlook__mark--${t.verdict}`} cx={x(i)} cy={y(heights[i])} r={i === now ? 5 : 3} />
        ))}
        <circle className="dtip__now" cx={x(now)} cy={y(heights[now])} r="6.5" />
      </svg>
      {trend.length > 1 && (
        <div className="dtip__years"><span>{trend[0].year}</span><span>Filed outlook</span><span>{trend.at(-1).year}</span></div>
      )}
    </div>
  );
}

// The opening chart's tooltip: one district's verdict in the year on show, and
// how its filed outlook has moved.
export default function DistrictTip({ name, snap, trend, style }) {
  return (
    <div className="charttip ctip dtip" style={style}>
      <span className="ctip__name">{name}</span>
      <div className={`dtip__verdict ${snap.verdict === "short" ? "ctip__share--short" : ""}`}>
        {VERDICTS[snap.verdict].label} <b>{moneyCompact(Math.abs(snap.fin.surplus))}</b>
      </div>
      {snap.zeroRevenue && <div className="ctip__zero">{shortCaution(1, 1)}</div>}
      <Trend trend={trend} year={snap.fin.year} />
      <dl className="ctip__foot dtip__foot">
        <div><dt>Increment</dt><dd>{moneyCompact(snap.increment)}</dd></div>
        <div><dt>Scheduled end</dt><dd>{snap.termYear}</dd></div>
      </dl>
    </div>
  );
}
