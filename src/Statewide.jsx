import { useState } from "react";
import { countyName, moneyCompact, percent, rankCounties } from "./scorecard.js";

const SORT_LABELS = { increment: "Increment locked", short: "Share short" };

export default function Statewide({ index, onSelect }) {
  const [sort, setSort] = useState("increment");
  const top = index.statewide;
  const rows = rankCounties(index.counties, sort);
  const max = Math.max(...rows.map((c) => c.increment));

  return (
    <>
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
          <span className="ledger__fig ledger__fig--short">
            {top.shortCount} of {top.reportedCount.toLocaleString("en-US")}
          </span>
          <span className="ledger__label">districts projected short by their own filings</span>
        </div>
        <div className="ledger__item">
          <span className="ledger__fig">{index.counties.length}</span>
          <span className="ledger__label">counties with a district on record</span>
        </div>
      </section>

      <div className="controls">
        <div className="controls__sorts" role="group" aria-label="Rank counties">
          {Object.entries(SORT_LABELS).map(([key, label]) => (
            <button key={key} className={`sortbtn ${sort === key ? "sortbtn--on" : ""}`}
              onClick={() => setSort(key)} aria-pressed={sort === key}>
              {label}{sort === key && " ↓"}
            </button>
          ))}
        </div>
      </div>

      <table className="ranking">
        <thead>
          <tr>
            <th scope="col">County</th>
            <th scope="col" className="ranking__num">Increment, {index.valueYear}</th>
            <th scope="col" className="ranking__barcol"><span className="sr">Increment, to scale</span></th>
            <th scope="col" className="ranking__num">Districts short</th>
            <th scope="col" className="ranking__num">Share</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.slug}>
              <th scope="row">
                <button className="ranking__county" onClick={() => onSelect(c.slug)}>
                  {countyName(c.county)}
                </button>
              </th>
              <td className="ranking__num">{moneyCompact(c.increment)}</td>
              <td className="ranking__barcol" aria-hidden="true">
                <svg width="100%" height="10">
                  <rect width={`${(Math.max(c.increment, 0) / max) * 100}%`} height="10" rx="2" />
                </svg>
              </td>
              <td className="ranking__num">{c.shortCount} of {c.reportedCount}</td>
              <td className="ranking__num">{percent(c.shortCount, c.reportedCount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
