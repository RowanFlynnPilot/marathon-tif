import { useState } from "react";
import WisconsinMap, { HOME, shade } from "./WisconsinMap.jsx";
import { countyName, moneyCompact, percent, rankCounties } from "./scorecard.js";

export default function Statewide({ index, leaving, onSelect, onOpen }) {
  const [sort, setSort] = useState("increment");
  const top = index.statewide;
  const [sortDir, setSortDir] = useState(1);
  const rows = rankCounties(index.counties, sort, sortDir);
  const max = Math.max(...rows.map((c) => c.increment));
  const heading = (key, label, className) => {
    const on = sort === key;
    const descends = (key === "county") !== (sortDir === 1);
    return (
      <th scope="col" className={className} aria-sort={on ? (descends ? "descending" : "ascending") : undefined}>
        <button className="board__sort" aria-pressed={on}
          onClick={() => { setSortDir(on ? -sortDir : 1); setSort(key); }}>
          {label}
          {on && <span className="board__arrow" aria-hidden="true">{descends ? "↓" : "↑"}</span>}
        </button>
      </th>
    );
  };

  return (
    <>
      <WisconsinMap index={index} leaving={leaving} onOpen={onOpen} />

      <section className="ledger" aria-label="Statewide totals">
        <div className="ledger__item">
          <span className="ledger__fig">{moneyCompact(top.increment)}</span>
          <span className="ledger__label">
            of property value locked as increment across {top.activeCount.toLocaleString("en-US")} active districts ({index.valueYear})
          </span>
        </div>
        <div className="ledger__item">
          <span className="ledger__fig">{moneyCompact(top.taxCollected)}</span>
          <span className="ledger__label">
            in property taxes those districts collected on increment in {top.taxYear}
          </span>
        </div>
        <div className="ledger__item">
          <span className="ledger__fig">{index.counties.length}</span>
          <span className="ledger__label">counties with a district on record</span>
        </div>
      </section>

      <table className="ranking">
        <thead>
          <tr>
            {heading("county", "County", "ranking__name")}
            <td className="ranking__bar" />
            {heading("increment", `Increment, ${index.valueYear}`, "ranking__num")}
            {heading("tax", `${top.taxYear} taxes`, "ranking__num ranking__tax")}
            {heading("count", "Districts short", "ranking__num ranking__count")}
            {heading("share", "Share short", "ranking__num ranking__share")}
            <td className="ranking__open" />
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => {
            const short = c.reportedCount ? `${c.shortCount} of ${c.reportedCount}` : "—";
            const taxes = c.taxYear ? moneyCompact(c.taxCollected) : "—";
            const older = c.taxYear && c.taxYear !== top.taxYear && ` (${c.taxYear})`;
            return (
              // The button is the keyboard's way in; the rest of the row is for pointers.
              <tr key={c.slug} className={c.slug === HOME ? "ranking__home" : undefined} onClick={() => onSelect(c.slug)}>
                <th scope="row" className={`ranking__name ranking--${shade(c).key}`}>
                  <button className="ranking__county">{countyName(c.county)}</button>
                  <span className="ranking__sub">{c.reportedCount ? `${short} short` : "None reported"}</span>
                </th>
                <td className="ranking__bar" aria-hidden="true">
                  <span className="ranking__inc" style={{ width: `${(Math.max(c.increment, 0) / max) * 100}%` }} />
                </td>
                <td className="ranking__num">
                  <span className="cell__fig--lead">{moneyCompact(c.increment)}</span>
                  <span className="ranking__sub">{c.taxYear && `${taxes} taxes`}{older}</span>
                </td>
                <td className="ranking__num ranking__tax">{taxes}{older}</td>
                <td className="ranking__num ranking__count">{short}</td>
                <td className="ranking__num ranking__share">
                  <span className="ranking__pct">{percent(c.shortCount, c.reportedCount)}</span>
                  <span className="ranking__track" aria-hidden="true">
                    <span style={{ width: percent(c.shortCount, c.reportedCount || 1) }} />
                  </span>
                </td>
                <td className="ranking__open" aria-hidden="true"><span className="ranking__go" /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
