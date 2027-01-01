import { money, multiple } from "./scorecard.js";

// The latest certified value as one bar: the base, and the increment on top of
// it. Where value has fallen below the base, the missing part is an outline.
export default function Worth({ snap }) {
  const { year, baseValue, currentValue, increment } = snap.val;
  const whole = Math.max(baseValue, currentValue);
  const pct = (v) => `${(v / whole) * 100}%`;
  return (
    <section className={`worth ${snap.growth === null ? "worth--flat" : ""}`}>
      {snap.growth !== null && (
        <p className="worth__growth">
          <strong>{multiple(snap.growth)}</strong>
          <span>Value growth</span>
        </p>
      )}
      <div className="split__head">
        <h3 className="split__title">{year} property value</h3>
        <p className="split__total">Current value <strong>{money(currentValue)}</strong></p>
      </div>
      {whole > 0 && (
        <div className="worth__bar" aria-hidden="true">
          {Math.min(baseValue, currentValue) > 0 && (
            <span className="worth__base" style={{ width: pct(Math.min(baseValue, currentValue)) }} />
          )}
          {increment !== 0 && <span className={increment > 0 ? "worth__gain" : "worth__lost"} />}
        </div>
      )}
      <dl className="worth__key">
        <div className="worth__key--base"><dt>Base value</dt><dd>{money(baseValue)}</dd></div>
        <div className={increment < 0 ? "worth__key--lost" : "worth__key--gain"}>
          <dt>Increment</dt><dd>{increment < 0 && "−"}{money(Math.abs(increment))}</dd>
        </div>
      </dl>
    </section>
  );
}
