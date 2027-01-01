import { extent, moneyCompact, percent, shortCaution, shortHeadline } from "./scorecard.js";

// One dot per district that has reported, short ones first; hollow where the
// filing projected $0 in revenue.
function Dots({ short, zeroRevenue, total }) {
  const size = total > 90 ? 6 : total > 40 ? 8 : 11;
  const kind = (i) => (i < short - zeroRevenue ? "short" : i < short ? "zero" : "rest");
  return (
    <div className="ctip__dots" style={{ "--dot": `${size}px` }}>
      {Array.from({ length: total }, (_, i) => <i key={i} className={`ctip__dot ctip__dot--${kind(i)}`} />)}
    </div>
  );
}

// The state map's tooltip: one county's outline, verdict count and increment.
export default function CountyTip({ shape, style }) {
  const { county } = shape;
  const { w, h, cx, cy } = extent(shape.path);
  const reported = county?.reportedCount;
  return (
    <div className="charttip ctip" style={style}>
      <div className="ctip__head">
        <span className="ctip__name">{shape.name} County</span>
        <svg viewBox={`${cx - w / 2 - 2} ${cy - h / 2 - 2} ${w + 4} ${h + 4}`} width="46" height="38" aria-hidden="true">
          <path d={shape.path} className={`county county--${shape.shade.key}`} />
        </svg>
      </div>
      {reported > 0 ? (
        <>
          <div className="ctip__verdict">
            <span className={`ctip__share ${county.shortCount ? "ctip__share--short" : ""}`}>
              {percent(county.shortCount, reported)}
            </span>
            <span>{shortHeadline(county.shortCount, reported)}</span>
          </div>
          <Dots short={county.shortCount} zeroRevenue={county.zeroRevenueCount} total={reported} />
          {county.zeroRevenueCount > 0 && (
            <div className="ctip__zero">
              <i className="ctip__dot ctip__dot--zero" />
              {shortCaution(county.zeroRevenueCount, county.shortCount)}
            </div>
          )}
        </>
      ) : (
        <div>{shape.shade.label}</div>
      )}
      {county && (
        <div className="ctip__foot"><span>Increment</span><b>{moneyCompact(county.increment)}</b></div>
      )}
    </div>
  );
}
